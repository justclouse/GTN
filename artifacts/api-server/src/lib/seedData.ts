import { db } from "@workspace/db";
import {
  reserveDecisionsTable,
  decisionReviewsTable,
  decisionOutcomesTable,
  agentRecommendationsTable,
  ingestionRunsTable,
  seededTable,
} from "@workspace/db";
import { sql } from "drizzle-orm";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
} from "@workspace/db";
import { logger } from "./logger";
import { ingestFromDataDir } from "./data/ingest";

/**
 * Database seeding.
 * ------------------------------------------------------------------
 * Core facts (products, sales, channels, reserves, alerts, business events) are
 * NOT generated here anymore — they are INGESTED from the committed CSV input
 * contract (see lib/data/ingest.ts + lib/data/contract.ts). That is the data
 * Genentech swaps for their ontology output via AIP.
 *
 * What remains here are DECISION OVERLAYS — the demo's institutional history
 * (prior approved quarters, their multi-step review trails, and recorded
 * outcomes). These are governance records layered on top of the source facts,
 * not source facts themselves, so they stay code-seeded.
 */

// Bump whenever the CSV input contract, the ingestion logic, or the decision
// overlays below change — the seeder uses this to wipe and re-seed instead of
// returning early.
const SEED_VERSION = "2026-06-24.v10";

export async function seedDatabase(): Promise<void> {
  const existing = await db.select().from(seededTable).limit(1);
  if (existing.length > 0 && existing[0].done && existing[0].version === SEED_VERSION) {
    logger.info({ version: SEED_VERSION }, "Database already seeded at current version, skipping");
    return;
  }
  if (existing.length > 0 && existing[0].done) {
    logger.info(
      { storedVersion: existing[0].version, currentVersion: SEED_VERSION },
      "Seed payload version changed — wiping and re-seeding",
    );
  }

  // ── Core facts: ingest from the CSV input contract ──────────────────────
  const { alertCount, eventCount } = await ingestFromDataDir();
  logger.info({ alertCount, eventCount }, "Core GTN data ingested from CSV contract");

  // Record the seed-time ingestion run so the Data Intake page has a baseline.
  const countOf = async (table: typeof productsTable | typeof monthlyDataTable | typeof reserveDataTable | typeof channelDataTable) => {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
    return row?.n ?? 0;
  };
  await db.delete(ingestionRunsTable);
  await db.insert(ingestionRunsTable).values({
    source: "seed",
    status: "SUCCESS",
    productCount: await countOf(productsTable),
    monthlyRowCount: await countOf(monthlyDataTable),
    reserveRowCount: await countOf(reserveDataTable),
    channelRowCount: await countOf(channelDataTable),
    alertCount,
    eventCount,
    note: `Seeded from committed CSV contract (${SEED_VERSION})`,
    ranBy: "system (seed)",
  });

  // ────────────────────────────────────────────────────────────────────────
  // Decision overlay 1 — prior quarter decisions. Approver is the VP; the
  // multi-step trail (analyst review → analyst concur → VP approve) lives in
  // decision_reviews so the audit pack can render the full chain.
  // ────────────────────────────────────────────────────────────────────────
  await db.delete(reserveDecisionsTable);
  await db.insert(reserveDecisionsTable).values([
    {
      quarter: "2025-Q2",
      quarterLabel: "Q2 2025",
      action: "INCREASE",
      totalAdjustmentDollars: 13_043_414,
      netSalesImpactDollars: -13_043_414,
      rationale:
        "Keytruda 340B Chargebacks ran $13.0M over forecast in Jun 2025 driven by 340B covered entity expansion. Booked an additional accrual of $13.0M reducing Q2 net sales by the same amount.",
      status: "APPROVED",
      approvedAt: new Date("2025-07-14T16:30:00Z"),
      approvedBy: "M. Chen, VP Finance",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      action: "INCREASE",
      totalAdjustmentDollars: 7_983_217,
      netSalesImpactDollars: -7_983_217,
      rationale:
        "Ocrevus Medicaid Rebates exceeded forecast by $8.0M in Aug 2025 due to broader state Medicaid utilization. Booked $8.0M increase to Medicaid reserves; net sales lowered by $8.0M for Q3 close.",
      status: "APPROVED",
      approvedAt: new Date("2025-10-12T18:15:00Z"),
      approvedBy: "M. Chen, VP Finance",
    },
  ]);
  logger.info("Prior quarter decisions seeded");

  // ────────────────────────────────────────────────────────────────────────
  // Decision overlay 2 — multi-step approval trail. Every approved quarter
  // gets the same shape (Sr Analyst recommends → Sr Analyst concurs → VP
  // approves), reading as enterprise governance rather than single-approver.
  // ────────────────────────────────────────────────────────────────────────
  await db.delete(decisionReviewsTable);
  const reviewSeed = [
    { quarter: "2025-Q2", base: new Date("2025-07-09T13:30:00Z") },
    { quarter: "2025-Q3", base: new Date("2025-10-07T13:30:00Z") },
  ];
  const reviewRows = reviewSeed.flatMap(({ quarter, base }) => {
    const day1 = new Date(base);
    const day1b = new Date(base.getTime() + 2.5 * 60 * 60 * 1000);
    const day3 = new Date(base.getTime() + 5 * 24 * 60 * 60 * 1000);
    return [
      {
        quarter,
        reviewerName: "K. Patel",
        reviewerRole: "Sr. Reserves Analyst — Medicaid",
        action: "RECOMMENDED",
        comments:
          "Variance attribution reviewed. Drivers reconcile to underlying business events. Recommend VP approval.",
        reviewedAt: day1,
        sequence: 1,
      },
      {
        quarter,
        reviewerName: "J. Lee",
        reviewerRole: "Sr. Reserves Analyst — Federal",
        action: "CONCURRED",
        comments:
          "340B and Part D portions verified against CMS and contract data. Concur with recommended adjustment.",
        reviewedAt: day1b,
        sequence: 2,
      },
      {
        quarter,
        reviewerName: "M. Chen",
        reviewerRole: "VP Finance",
        action: "APPROVED",
        comments:
          "Approved for booking. Materiality threshold met; methodology disclosures in order.",
        reviewedAt: day3,
        sequence: 3,
      },
    ];
  });
  await db.insert(decisionReviewsTable).values(reviewRows);
  logger.info({ count: reviewRows.length }, "Decision review trail seeded");

  // ────────────────────────────────────────────────────────────────────────
  // Decision overlay 3 — Outcome Learning Agent institutional memory. Each
  // prior approved decision gets a recorded outcome so the agent can score
  // decision quality and surface "what happened last time we faced a similar
  // drift". Reset the recommendation status overlay too so the demo starts
  // from a clean slate.
  // ────────────────────────────────────────────────────────────────────────
  await db.delete(agentRecommendationsTable);
  await db.delete(decisionOutcomesTable);
  await db.insert(decisionOutcomesTable).values([
    {
      quarter: "2025-Q2",
      quarterLabel: "Q2 2025",
      productCode: "ONCS",
      productName: "Keytruda",
      reserveCategory: "340B_Chargebacks",
      recommendation:
        "Rebaseline 340B chargeback rate +640bps and book $13.0M incremental accrual following HRSA covered-entity expansion.",
      approvedAction: "INCREASE",
      approvedAmountDollars: 13_043_414,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "July 14, 2025",
      actualOutcome:
        "Expanded covered-entity volume persisted through Q3-Q4. Realized 340B chargeback rate settled at 28.4% vs the 28.6% rebaselined assumption — the increase was warranted and held.",
      varianceAfterDecisionBps: -20,
      decisionQuality: "CORRECT",
      notes:
        "Sustained structural shift correctly identified as recurring. Reserve held within 20bps of rebaselined rate in the two quarters after the decision.",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      productCode: "NEUR",
      productName: "Ocrevus",
      reserveCategory: "Medicaid_Rebates",
      recommendation:
        "Book $8.0M incremental Medicaid reserve and rebaseline URA +960bps after FDA SPMS label expansion triggered a Best Price recalculation.",
      approvedAction: "INCREASE",
      approvedAmountDollars: 7_983_217,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "October 12, 2025",
      actualOutcome:
        "Best Price recalculation captured a one-time true-up that partially reversed in Q4 as utilization normalized. Realized Medicaid rate came in ~180bps below the rebaselined level — the accrual was modestly conservative.",
      varianceAfterDecisionBps: -180,
      decisionQuality: "OVER_RESERVED",
      notes:
        "Statutory true-up component should have been split from the recurring rate step; ~$1.3M of the accrual released the following quarter. Lesson: separate one-time true-ups from structural rate changes when sizing the reserve.",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      productCode: "CARD",
      productName: "Eliquis",
      reserveCategory: "Medicare_Part_D",
      recommendation:
        "Hold Part D rate; treat the Q3 2024 LIS retro catch-up as a non-recurring true-up rather than a rate change.",
      approvedAction: "NO_CHANGE",
      approvedAmountDollars: 0,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "October 12, 2025",
      actualOutcome:
        "Correct call — the LIS catch-up did not recur. Part D rate reverted to ~6.0% baseline within one month and no rebaseline was needed.",
      varianceAfterDecisionBps: 5,
      decisionQuality: "CORRECT",
      notes:
        "Good discrimination between a one-time statutory catch-up and a structural rate step. No over-reservation.",
    },
  ]);
  logger.info("Decision outcomes seeded");

  // Mark as seeded
  await db.delete(seededTable);
  await db.insert(seededTable).values({ done: true, version: SEED_VERSION });
  logger.info("Database seeding complete");
}
