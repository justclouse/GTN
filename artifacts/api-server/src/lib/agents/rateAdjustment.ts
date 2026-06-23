import { db } from "@workspace/db";
import { agentRecommendationsTable, decisionOutcomesTable } from "@workspace/db";
import {
  type DataSnapshot,
  type RateCell,
  type Confidence,
  RULES,
  monthToQuarter,
  categoryLabel,
  formatDollars,
  findLinkedEvent,
} from "./shared";

// ──────────────────────────────────────────────────────────────────────────
// Rate Adjustment Agent (flagship). For every assumption whose actual reserve
// rate has sustained a ≥150bps drift, it recommends a rebaselined rate and
// sizes the dollar impact — both the catch-up already incurred and the forward
// quarterly run-rate. Status (accept/dismiss/review) is an overlay persisted in
// agent_recommendations; the recommendation itself is always recomputed.
// ──────────────────────────────────────────────────────────────────────────

export type RecommendationStatus = "OPEN" | "ACCEPTED" | "DISMISSED" | "IN_REVIEW";

export interface RateEvidenceRow {
  month: number;
  monthLabel: string;
  actualRatePct: number;
  forecastRatePct: number;
  driftBps: number;
  varianceDollars: number;
  grossSalesDollars: number;
}

export interface HistoricalComparison {
  decisionsConsidered: number;
  correct: number;
  overReserved: number;
  underReserved: number;
  lesson: string | null;
}

export interface RateRecommendation {
  recKey: string; // productCode|reserveCategory
  productCode: string;
  productName: string;
  reserveCategory: string;
  reserveCategoryLabel: string;
  quarter: string;
  latestMonthLabel: string;
  currentForecastRatePct: number;
  realizedRatePct: number; // trailing-3mo average actual
  recommendedRatePct: number;
  changeBps: number;
  action: "INCREASE" | "RELEASE";
  monthsSustained: number;
  catchUpDollars: number; // cumulative under/over-reserve already incurred over the run
  forwardQuarterlyImpactDollars: number; // applying the rate change to next quarter's run-rate
  netSalesImpactDollars: number;
  confidence: Confidence;
  confidenceReason: string;
  rationale: string;
  evidence: RateEvidenceRow[];
  linkedEvent: {
    eventId: string;
    eventType: string;
    description: string;
    eventDateLabel: string;
    recurring: boolean;
  } | null;
  historicalComparison: HistoricalComparison;
  status: RecommendationStatus;
  statusBy: string | null;
  statusNote: string | null;
  statusAtLabel: string | null;
}

function evidenceRow(c: RateCell): RateEvidenceRow {
  return {
    month: c.month,
    monthLabel: c.monthLabel,
    actualRatePct: c.actualRatePct,
    forecastRatePct: c.forecastRatePct,
    driftBps: c.driftBps,
    varianceDollars: c.varianceDollars,
    grossSalesDollars: c.grossSalesDollars,
  };
}

/** Trailing consecutive months (ending at latest) with same-direction drift ≥ floor. */
function trailingDriftRun(cells: RateCell[]): RateCell[] {
  const run: RateCell[] = [];
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i];
    if (Math.abs(c.driftBps) < RULES.SUSTAINED_DRIFT_BPS) break;
    if (run.length > 0 && Math.sign(c.driftBps) !== Math.sign(run[0].driftBps)) break;
    run.unshift(c);
  }
  return run;
}

async function buildHistoricalComparison(action: "INCREASE" | "RELEASE"): Promise<HistoricalComparison> {
  // Look at prior rate-rebaseline decisions of the same direction to learn from outcomes.
  const outcomes = await db.select().from(decisionOutcomesTable);
  const relevant = outcomes.filter((o) => o.approvedAction === action);
  const correct = relevant.filter((o) => o.decisionQuality === "CORRECT").length;
  const overReserved = relevant.filter((o) => o.decisionQuality === "OVER_RESERVED").length;
  const underReserved = relevant.filter((o) => o.decisionQuality === "UNDER_RESERVED").length;
  // Surface the most instructive non-perfect outcome's note as the lesson.
  const lessonRow = relevant.find((o) => o.decisionQuality !== "CORRECT" && o.notes);
  return {
    decisionsConsidered: relevant.length,
    correct,
    overReserved,
    underReserved,
    lesson: lessonRow?.notes ?? null,
  };
}

function deriveConfidence(monthsSustained: number, recurringEvent: boolean): { confidence: Confidence; reason: string } {
  if (recurringEvent && monthsSustained >= 3) {
    return {
      confidence: "High",
      reason: `${monthsSustained} months of sustained drift tied to a recurring structural event`,
    };
  }
  if (monthsSustained >= 2) {
    return {
      confidence: "Medium",
      reason: recurringEvent
        ? `Drift sustained ${monthsSustained} months with a structural driver, but a shorter history`
        : `Drift sustained ${monthsSustained} months but no linked structural event yet`,
    };
  }
  return { confidence: "Low", reason: `Drift only ${monthsSustained} month(s) — needs corroboration` };
}

export async function buildRateRecommendations(snap: DataSnapshot): Promise<RateRecommendation[]> {
  // Load the status overlay once.
  const overlays = await db.select().from(agentRecommendationsTable);
  const overlayByKey = new Map(overlays.map((o) => [o.recKey, o]));

  const recs: RateRecommendation[] = [];
  for (const [key, cells] of snap.byKey) {
    const run = trailingDriftRun(cells);
    if (run.length < RULES.SUSTAINED_DRIFT_MONTHS) continue; // only actionable, sustained drift

    const [productCode, reserveCategory] = key.split("|");
    const latest = cells[cells.length - 1];
    const realizedRatePct = run.reduce((s, c) => s + c.actualRatePct, 0) / run.length;
    const currentForecastRatePct = latest.forecastRatePct;
    const recommendedRatePct = realizedRatePct;
    const changeBps = (recommendedRatePct - currentForecastRatePct) * 100;
    const action: "INCREASE" | "RELEASE" = changeBps >= 0 ? "INCREASE" : "RELEASE";

    // Catch-up: cumulative variance already incurred over the drift run.
    const catchUpDollars = run.reduce((s, c) => s + c.varianceDollars, 0);
    // Forward quarterly run-rate impact: apply the rate change to the trailing quarter gross.
    const trailingGross = run.reduce((s, c) => s + c.grossSalesDollars, 0);
    const avgMonthlyGross = trailingGross / run.length;
    const forwardQuarterlyImpactDollars = (changeBps / 10000) * avgMonthlyGross * 3;

    const event = findLinkedEvent(snap, productCode, reserveCategory, latest.month);
    const { confidence, reason } = deriveConfidence(run.length, event?.recurring ?? false);
    const historicalComparison = await buildHistoricalComparison(action);

    const dir = changeBps >= 0 ? "+" : "";
    const eventPhrase = event
      ? ` The drift is linked to ${event.eventId} (${event.description}${event.recurring ? ", recurring" : ", one-time"}).`
      : " No structural business event is tagged to this drift yet — treat with caution.";
    const lessonPhrase = historicalComparison.lesson
      ? ` Prior outcomes (${historicalComparison.correct} correct, ${historicalComparison.overReserved} over-reserved): ${historicalComparison.lesson}`
      : "";
    const rationale = `${latest.productName} ${categoryLabel(reserveCategory)} actuals have held at ~${realizedRatePct.toFixed(1)}% for ${run.length} months while the forecast still assumes ${currentForecastRatePct.toFixed(1)}% — a ${dir}${changeBps.toFixed(0)}bps gap. Recommend rebaselining the rate to ${recommendedRatePct.toFixed(1)}%, booking ${formatDollars(catchUpDollars)} of catch-up reserve and carrying ~${formatDollars(forwardQuarterlyImpactDollars)} of additional reserve per forward quarter.${eventPhrase}${lessonPhrase}`;

    const overlay = overlayByKey.get(key);

    recs.push({
      recKey: key,
      productCode,
      productName: latest.productName,
      reserveCategory,
      reserveCategoryLabel: categoryLabel(reserveCategory),
      quarter: monthToQuarter(latest.month).quarter,
      latestMonthLabel: latest.monthLabel,
      currentForecastRatePct,
      realizedRatePct,
      recommendedRatePct,
      changeBps,
      action,
      monthsSustained: run.length,
      catchUpDollars,
      forwardQuarterlyImpactDollars,
      netSalesImpactDollars: -catchUpDollars,
      confidence,
      confidenceReason: reason,
      rationale,
      evidence: run.map(evidenceRow),
      linkedEvent: event
        ? {
            eventId: event.eventId,
            eventType: event.eventType,
            description: event.description,
            eventDateLabel: event.eventDateLabel,
            recurring: event.recurring,
          }
        : null,
      historicalComparison,
      status: (overlay?.status as RecommendationStatus) ?? "OPEN",
      statusBy: overlay?.decidedBy ?? null,
      statusNote: overlay?.note ?? null,
      statusAtLabel: overlay?.decidedAt ? overlay.decidedAt.toISOString() : null,
    });
  }

  // Largest absolute change first.
  return recs.sort((a, b) => Math.abs(b.changeBps) - Math.abs(a.changeBps));
}

export async function getRateRecommendation(snap: DataSnapshot, recKey: string): Promise<RateRecommendation | null> {
  const all = await buildRateRecommendations(snap);
  return all.find((r) => r.recKey === recKey) ?? null;
}
