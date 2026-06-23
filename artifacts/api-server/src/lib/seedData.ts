import { db } from "@workspace/db";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
  alertsTable,
  reserveDecisionsTable,
  businessEventsTable,
  decisionReviewsTable,
  decisionOutcomesTable,
  agentRecommendationsTable,
  seededTable,
} from "@workspace/db";
import { eq, and, gte, lte } from "drizzle-orm";
import { logger } from "./logger";

const PRODUCTS = [
  {
    code: "ONCS",
    name: "Keytruda",
    therapeuticArea: "Oncology",
    annualCostPerPatient: 150000,
    primaryChannels: "340B-heavy (~45%), Medicare, Commercial",
  },
  {
    code: "CARD",
    name: "Eliquis",
    therapeuticArea: "Cardiology",
    annualCostPerPatient: 5000,
    primaryChannels: "Commercial-heavy, Medicare Part D, some Medicaid",
  },
  {
    code: "NEUR",
    name: "Ocrevus",
    therapeuticArea: "Neurology",
    annualCostPerPatient: 80000,
    primaryChannels: "Mixed: Medicaid, Commercial, 340B",
  },
  {
    code: "IMMU",
    name: "Dupixent",
    therapeuticArea: "Immunology",
    annualCostPerPatient: 60000,
    primaryChannels: "Commercial-heavy, copay-card-heavy",
  },
];

const CHANNELS = ["Commercial", "Medicaid_FFS", "Medicaid_MCO", "340B", "Medicare_Part_D", "VA_DoD", "Cash"];

const RESERVE_CATEGORIES = [
  "Medicaid_Rebates",
  "340B_Chargebacks",
  "Commercial_Rebates",
  "Medicare_Part_D",
  "Copay_Cards",
  "Returns",
  "Wholesaler_Fees",
  "Prompt_Pay",
];

// Realistic monthly channel mixes per product (sums to 100%)
const CHANNEL_MIX: Record<string, Record<string, number>> = {
  ONCS: {
    Commercial: 0.25,
    Medicaid_FFS: 0.05,
    Medicaid_MCO: 0.04,
    "340B": 0.45,
    Medicare_Part_D: 0.15,
    VA_DoD: 0.04,
    Cash: 0.02,
  },
  CARD: {
    Commercial: 0.45,
    Medicaid_FFS: 0.06,
    Medicaid_MCO: 0.07,
    "340B": 0.08,
    Medicare_Part_D: 0.28,
    VA_DoD: 0.04,
    Cash: 0.02,
  },
  NEUR: {
    Commercial: 0.32,
    Medicaid_FFS: 0.12,
    Medicaid_MCO: 0.13,
    "340B": 0.22,
    Medicare_Part_D: 0.12,
    VA_DoD: 0.05,
    Cash: 0.04,
  },
  IMMU: {
    Commercial: 0.55,
    Medicaid_FFS: 0.08,
    Medicaid_MCO: 0.09,
    "340B": 0.10,
    Medicare_Part_D: 0.10,
    VA_DoD: 0.05,
    Cash: 0.03,
  },
};

// Base reserve rates per category (as % of gross sales)
const BASE_RESERVE_RATES: Record<string, Record<string, number>> = {
  ONCS: {
    Medicaid_Rebates: 0.09,
    "340B_Chargebacks": 0.22,
    Commercial_Rebates: 0.06,
    Medicare_Part_D: 0.05,
    Copay_Cards: 0.02,
    Returns: 0.01,
    Wholesaler_Fees: 0.04,
    Prompt_Pay: 0.02,
  },
  CARD: {
    Medicaid_Rebates: 0.10,
    "340B_Chargebacks": 0.03,
    Commercial_Rebates: 0.14,
    Medicare_Part_D: 0.06,
    Copay_Cards: 0.03,
    Returns: 0.008,
    Wholesaler_Fees: 0.045,
    Prompt_Pay: 0.02,
  },
  NEUR: {
    Medicaid_Rebates: 0.12,
    "340B_Chargebacks": 0.10,
    Commercial_Rebates: 0.10,
    Medicare_Part_D: 0.04,
    Copay_Cards: 0.04,
    Returns: 0.012,
    Wholesaler_Fees: 0.04,
    Prompt_Pay: 0.02,
  },
  IMMU: {
    Medicaid_Rebates: 0.08,
    "340B_Chargebacks": 0.05,
    Commercial_Rebates: 0.18,
    Medicare_Part_D: 0.04,
    Copay_Cards: 0.07,
    Returns: 0.01,
    Wholesaler_Fees: 0.04,
    Prompt_Pay: 0.02,
  },
};

// Base WAC ($/unit) and base units/month
// WAC calibrated to real top-10 biotech comps:
//   ONCS ~ Keytruda (pembrolizumab): $12,500/infusion, ~$150K/yr
//   CARD ~ Eliquis (apixaban):        $417/month, ~$5K/yr
//   NEUR ~ Ocrevus (ocrelizumab):     $6,667/infusion-equivalent, ~$80K/yr
//   IMMU ~ Dupixent (dupilumab):      $5,000/month, ~$60K/yr
const PRODUCT_WAC: Record<string, number> = {
  ONCS: 12500,
  CARD: 417,
  NEUR: 6667,
  IMMU: 5000,
};

// Monthly patient volumes calibrated to real 2024 US market data:
//   ONCS: ~16,000 patients/month → ~$2.4B/yr gross (Keytruda mid-tier indication)
//   CARD: ~900,000 Rx/month     → ~$4.5B/yr gross (Eliquis top oral anticoagulant)
//   NEUR: ~12,000 patients/month → ~$960M/yr gross  (Ocrevus MS indication)
//   IMMU: ~18,000 patients/month → ~$1.1B/yr gross  (Dupixent atopic derm)
const PRODUCT_BASE_UNITS: Record<string, number> = {
  ONCS: 16000,
  CARD: 900000,
  NEUR: 12000,
  IMMU: 18000,
};

const MONTHS_START = new Date(2024, 0, 1); // Jan 2024 = Month 1

function getMonthLabel(month: number): string {
  const date = new Date(MONTHS_START);
  date.setMonth(date.getMonth() + month - 1);
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function jitter(value: number, pct: number, rng: () => number): number {
  return value * (1 + (rng() - 0.5) * 2 * pct);
}

// Simple seeded PRNG for deterministic data
function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return ((s >>> 0) / 0x100000000);
  };
}

// Pre-baked variance events
// Multipliers calibrated to produce target variance $ amounts at real-world unit scales:
//   variance formula: accrued × (mult-1)×0.85 / (1 + (mult-1)×0.85)
// ONCS M18 340B: mult=1.30 → ~$12-13M variance at ~$225M/mo gross
// ONCS M24 Medicaid: mult=0.65 → ~-$6M favorable at ~$235M/mo gross
// NEUR M20 Medicaid: mult=1.80 → ~$8M variance at ~$90M/mo gross
// CARD M22 Commercial: mult=1.28 → ~$15M variance at ~$430M/mo gross
// IMMU M23 Copay: mult=1.55 → ~$4M variance at ~$105M/mo gross
// Each event ties a specific policy / contract-strategy change to the exact
// reserve-rate movement it caused. The pair (`rateDriftType`, `rateChangeReason`)
// answers two questions: *what kind* of rate drift this is, and *what specifically*
// happened to this product. `rateDriftType` enum:
//   STATUTORY    — forced by law/regulator (HRSA, §1927 Best Price, URA recalc)
//   CONTRACT     — negotiated commercial change (PBM tier, GPO, payer contract)
//   PROGRAM      — in-house program redesign (copay, hub, patient assistance)
//   METHODOLOGY  — forecast bias / accrual methodology unwinding
//   MIX          — channel/segment mix shift redirecting volume to deeper discounts
//   UTILIZATION  — true-up of underlying claim/utilization assumptions
type RateDriftType = "STATUTORY" | "CONTRACT" | "PROGRAM" | "METHODOLOGY" | "MIX" | "UTILIZATION";

// `forecastErrorOverride` lets an event express how badly the standing forecast
// missed the actual. Default damping is (mult-1)*0.85 (forecast partially
// anticipated). A full (mult-1) value means the forecast was completely stale
// (assumption never moved off baseline) — used for the sustained CARD drift so
// the Sentinel "Sustained Rate Drift" + "Forecast Staleness" checks genuinely fire.
const EVENTS: Record<string, Record<string, {type: string; description: string; rateDriftType: RateDriftType; rateChangeReason: string; multipliers: Record<string, number>; forecastErrorOverride?: number}>> = {
  ONCS: {
    "9": {
      type: "Specialty Pharmacy Chargeback Catch-Up",
      description: "Month 9: Specialty pharmacy 340B chargeback claims for Q1–Q2 2024 batch-resolved in Sep with higher-than-modeled covered-entity attribution. Retro true-up of ~$5M against Keytruda 340B reserve.",
      rateDriftType: "UTILIZATION",
      rateChangeReason: "Specialty 340B contract pharmacies submitted late chargeback claims for Q1–Q2 2024 that batch-resolved in Sep. Forecast assumed 22.0% effective chargeback rate; resolved attribution lifted the realized rate on the catch-up cohort to 25.9%, generating a one-time retro true-up.",
      // 1.18x on 340B chargebacks → ~$5M variance
      multipliers: { "340B_Chargebacks": 1.18 }
    },
    "18": {
      type: "340B Covered Entity Expansion",
      description: "Month 18: 340B covered entity expansion drove 18% unit surge in 340B channel. Reserve accrual up ~$12M vs forecast due to higher-than-expected CE participation and contract pharmacy volume growth.",
      rateDriftType: "STATUTORY",
      rateChangeReason: "HRSA approved 340B eligibility for two new oncology-focused health-system CEs that dispense Keytruda. Forecast held the chargeback rate at 22.0%; the new sites bill at deeper sub-ceiling 340B prices, lifting Keytruda's effective chargeback rate to 28.6%.",
      // Calibrated: 1.30x on 340B chargebacks → ~$12M variance at Keytruda-scale gross
      multipliers: { "340B_Chargebacks": 1.30, channel_340B: 1.18 }
    },
    "24": {
      type: "Medicaid True-Up",
      description: "Month 24: Late-arriving Medicaid claims from months 18–22 resolved positively. $6M favorable true-up as actual utilization came in below conservative accrual assumptions set post-340B surge.",
      rateDriftType: "METHODOLOGY",
      rateChangeReason: "Forecast held Keytruda Medicaid URA at the post-340B-surge conservative rate of 9.0%; state Medicaid utilization on the oncology indication normalized in Q4 and the effective rate settled at 5.9% — favorable true-up against the conservative-bias over-accrual.",
      // Favorable: accrued below forecast, ~-$6M
      multipliers: { Medicaid_Rebates: 0.65 }
    }
  },
  NEUR: {
    "14": {
      type: "Medicaid Managed-Care Mix Shift",
      description: "Month 14: Texas Medicaid managed-care expansion shifted ~6% of Ocrevus commercial volume into the Medicaid MCO channel. Deeper supplemental rebates lifted blended Medicaid rebate rate ~2.4 ppt; ~$3M unfavorable.",
      rateDriftType: "MIX",
      rateChangeReason: "Texas Medicaid managed-care expansion (effective 1/1/2025) moved ~6% of Ocrevus's commercial volume into the Medicaid MCO channel. State supplemental rebates on the MCO book ride deeper than the federal URA floor — Ocrevus's blended Medicaid rebate rate stepped from 12.0% to 14.4% as the channel mix re-weighted.",
      // 1.20x on Medicaid rebates → ~$3M variance + small mix shift
      multipliers: { Medicaid_Rebates: 1.20, channel_Medicaid_MCO: 1.30, channel_Commercial: 0.94 }
    },
    "20": {
      type: "Label Expansion - Medicaid Surge",
      description: "Month 20: FDA approval of new neurological indication drove 25% Medicaid utilization increase. Higher-acuity patients in Medicaid channel; reserve up ~$8M above forecast. URA recalculation pending.",
      rateDriftType: "STATUTORY",
      rateChangeReason: "FDA approved Ocrevus for secondary-progressive MS, triggering a Best Price recalculation under §1927(c)(1) that captured deeper specialty-payer discounts. Ocrevus's URA stepped from 12.0% to 21.6% with a one-time true-up applied this period.",
      // 1.80x on Medicaid rebates → ~$8M variance at Ocrevus-scale gross
      multipliers: { Medicaid_Rebates: 1.80, channel_Medicaid_FFS: 1.25, channel_Medicaid_MCO: 1.25 }
    }
  },
  CARD: {
    "11": {
      type: "Part D LIS Retro True-Up",
      description: "Month 11: CMS released a delayed batch of Q3 2024 Part D Low-Income Subsidy claims, retro-attributing higher-utilization LIS members to plan-year start. ~$10M unfavorable Part D rebate true-up on Eliquis.",
      rateDriftType: "UTILIZATION",
      rateChangeReason: "Q3 2024 Part D LIS (Low-Income Subsidy) claims processed late by CMS arrived in Nov 2024; the prior-period catch-up retro-attributed higher-utilization LIS members back to plan-year start. Eliquis's effective Part D rebate rate stepped from a forecast of 6.0% to a realized 7.4% on the resolved cohort.",
      // 1.23x on Medicare Part D → ~$10M variance at Eliquis-scale gross
      multipliers: { Medicare_Part_D: 1.23 }
    },
    "16": {
      type: "PBM Specialty-Mix Forecast Bias",
      description: "Month 16: Q1 2025 PBM commercial rebate claims came in higher than the retail-pharmacy-weighted forecast model anticipated. Specialty pharmacy spend on Eliquis ran ~10% above plan; ~$5M unfavorable rebate true-up.",
      rateDriftType: "METHODOLOGY",
      rateChangeReason: "Eliquis's commercial rebate forecast model is built on a retail-pharmacy-weighted specialty mix. Q1 2025 actual specialty-pharmacy claims came in ~10% higher than that mix assumption — under-accruing the deeper specialty-tier rebates and lifting Eliquis's effective commercial rebate rate from 14.0% to 15.4% on a true-up basis.",
      // 1.10x on commercial rebates → ~$5M variance at Eliquis-scale gross
      multipliers: { Commercial_Rebates: 1.10 }
    },
    "22": {
      type: "PBM Contract Renewal",
      description: "Month 22: PBM contract renewal moved Eliquis to Tier-2 preferred formulary. Commercial rebate rate stepped from 14.0% to 17.9% with a retro true-up back to plan-year start. The standing forecast assumption was NOT updated — actuals ran ~390bps over the 14.0% plan rate. Estimated ~$17M incremental reserve.",
      rateDriftType: "CONTRACT",
      rateChangeReason: "PBM contract amendment moved Eliquis from Tier-3 to Tier-2 preferred formulary status effective 1/1. Eliquis's commercial rebate rate stepped from 14.0% to 17.9% with a retro true-up back to plan-year start.",
      // 1.28x on commercial rebates → actual 17.9%. forecastErrorOverride 0.28
      // = full miss, so the standing forecast stays at the 14.0% baseline.
      multipliers: { Commercial_Rebates: 1.28 },
      forecastErrorOverride: 0.28,
    },
    "23": {
      type: "PBM Contract Renewal (Sustained)",
      description: "Month 23: Eliquis commercial rebate rate held at the new 17.9% Tier-2 level for a second consecutive month. The forecast assumption still sat at the stale 14.0% plan rate — sustained ~390bps drift, ~$17M further over-accrual vs plan.",
      rateDriftType: "CONTRACT",
      rateChangeReason: "Tier-2 PBM rebate economics persisted into month 2. Eliquis commercial rebate rate held at 17.9% while the standing forecast remained unchanged at 14.0% — the assumption is now demonstrably stale.",
      multipliers: { Commercial_Rebates: 1.28 },
      forecastErrorOverride: 0.28,
    },
    "24": {
      type: "PBM Contract Renewal (Sustained)",
      description: "Month 24: Eliquis commercial rebate rate remained at ~17.9% for a third consecutive month. The forecast began catching up (to ~15.5%) but still lagged actuals by ~240bps — the drift is structural, not a one-time true-up.",
      rateDriftType: "CONTRACT",
      rateChangeReason: "Third consecutive month at the Tier-2 17.9% level. The forecast partially re-based to ~15.5% but still trails the sustained 17.9% actual — confirming a structural rate step rather than a transient true-up.",
      // forecaster partially catches up: forecast ~15.5% (override 0.155) → ~240bps residual drift.
      multipliers: { Commercial_Rebates: 1.28 },
      forecastErrorOverride: 0.155,
    }
  },
  IMMU: {
    "12": {
      type: "Wholesaler DSA Renegotiation",
      description: "Month 12: Big-3 wholesaler renegotiated distribution service fees mid-Q4. Dupixent's wholesaler fee rate stepped up ~1.6 ppt with retroactive credit notes against Q4 invoices; ~$1.5M unfavorable.",
      rateDriftType: "CONTRACT",
      rateChangeReason: "Mid-Q4 2024 distribution-service-agreement renegotiation with the Big-3 wholesalers added new fee-for-service line items (cold-chain handling, EDI surcharge). Dupixent's wholesaler fee rate stepped from 4.0% to 5.6%, applied retroactively against Q4 invoices via credit notes.",
      // 1.40x on wholesaler fees → ~$1.5M variance at Dupixent-scale gross
      multipliers: { Wholesaler_Fees: 1.40 }
    },
    "23": {
      type: "Copay Program Redesign",
      description: "Month 23: Copay assistance program raised maximum benefit cap and expanded eligibility. Redemption rate increased ~30%, driving ~$4M unfavorable variance vs forecast. Higher commercial pull-through expected to follow.",
      rateDriftType: "PROGRAM",
      rateChangeReason: "Dupixent copay program redesign raised the per-patient cap from $7K to $13K and removed income gating. Redemption rate on Dupixent jumped from 7.0% to 10.9% as commercially-insured patients enrolled at higher rates.",
      // 1.55x on copay cards → ~$4M variance at Dupixent-scale gross
      multipliers: { Copay_Cards: 1.55 }
    }
  }
};

// Bump whenever EVENTS, PRODUCTS, channel mixes, base rates, or the
// reserve_decisions seed payload changes — the seeder uses this to wipe and
// re-seed instead of returning early.
const SEED_VERSION = "2026-06-23.v8";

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

  logger.info("Seeding GTN database with 24 months of synthetic data...");

  // Clear existing data
  await db.delete(alertsTable);
  await db.delete(reserveDataTable);
  await db.delete(channelDataTable);
  await db.delete(monthlyDataTable);
  await db.delete(productsTable);

  // Insert products
  await db.insert(productsTable).values(PRODUCTS);
  logger.info("Products inserted");

  const rng = seededRng(42);

  for (const product of PRODUCTS) {
    const code = product.code;
    const baseWac = PRODUCT_WAC[code];
    const baseUnits = PRODUCT_BASE_UNITS[code];
    const channelMix = CHANNEL_MIX[code];
    const baseRates = BASE_RESERVE_RATES[code];

    for (let month = 1; month <= 24; month++) {
      const event = EVENTS[code]?.[String(month)];

      // WAC inflates ~3% annually (0.25% per month)
      const wac = baseWac * Math.pow(1.0025, month - 1);

      // Units grow ~5% annually with noise
      let units = baseUnits * Math.pow(1.004, month - 1) * jitter(1, 0.03, rng);

      // Channel mix with event adjustments
      const adjustedMix = { ...channelMix };
      if (event?.multipliers) {
        for (const [key, mult] of Object.entries(event.multipliers)) {
          if (key.startsWith("channel_")) {
            const ch = key.replace("channel_", "");
            if (adjustedMix[ch] !== undefined) {
              adjustedMix[ch] = Math.min(1, adjustedMix[ch] * (mult as number));
            }
          }
        }
        // Renormalize
        const total = Object.values(adjustedMix).reduce((a, b) => a + b, 0);
        for (const ch of Object.keys(adjustedMix)) {
          adjustedMix[ch] = adjustedMix[ch] / total;
        }
      }

      const grossSalesUnits = units;
      const grossSalesDollars = units * wac;

      // Insert channel data
      for (const channel of CHANNELS) {
        const mixPct = adjustedMix[channel] ?? 0;
        const channelUnits = units * mixPct;
        const channelDollars = channelUnits * wac;
        await db.insert(channelDataTable).values({
          productCode: code,
          channel,
          month,
          units: channelUnits,
          dollars: channelDollars,
          channelMixPct: mixPct * 100,
        });
      }

      // Reserve data per category
      let totalReserve = 0;
      for (const cat of RESERVE_CATEGORIES) {
        let rate = baseRates[cat] ?? 0.02;
        
        // Apply event multipliers
        if (event?.multipliers?.[cat]) {
          rate = rate * (event.multipliers[cat] as number);
        }

        // Add some natural drift noise
        rate = rate * jitter(1, 0.04, rng);

        const accrued = grossSalesDollars * rate;

        // Forecast was made 1 month prior with some forecast error
        // Events create forecast errors
        const forecastError = event?.multipliers?.[cat]
          ? (event.forecastErrorOverride ?? (event.multipliers[cat] as number - 1) * 0.85)
          : (rng() - 0.5) * 0.06;
        const forecast = accrued / (1 + forecastError);
        const variance = accrued - forecast;
        const variancePct = forecast > 0 ? (variance / forecast) * 100 : 0;

        // Actual paid lags by 3-6 months
        const lagMonths = cat === "Medicaid_Rebates" ? 6 : cat === "340B_Chargebacks" ? 3 : 2;
        const actualPaid = month > lagMonths ? accrued * jitter(1, 0.02, rng) : 0;

        await db.insert(reserveDataTable).values({
          productCode: code,
          reserveCategory: cat,
          month,
          accruedReserveDollars: accrued,
          actualPaidDollars: actualPaid,
          reserveRatePct: rate * 100,
          forecastReserveDollars: forecast,
          varianceDollars: variance,
          variancePct,
        });

        totalReserve += accrued;
      }

      const netSales = grossSalesDollars - totalReserve;
      const gtnPct = (totalReserve / grossSalesDollars) * 100;

      await db.insert(monthlyDataTable).values({
        productCode: code,
        month,
        grossSalesUnits: grossSalesUnits,
        grossSalesDollars,
        wac,
        totalReserveDollars: totalReserve,
        netSalesDollars: netSales,
        gtnPct,
      });
    }
    logger.info({ code }, "Product data seeded");
  }

  // Generate alerts from reserve data variances
  // Alert rule: variance > $1M AND > 5% of forecast
  const allReserveData = await db.select().from(reserveDataTable);
  const alertsToInsert = [];

  for (const rd of allReserveData) {
    const absVariance = Math.abs(rd.varianceDollars);
    const absVariancePct = Math.abs(rd.variancePct);
    
    if (absVariance > 1_000_000 && absVariancePct > 5) {
      const severity = absVariance >= 10_000_000 ? "critical" : absVariance >= 5_000_000 ? "high" : "medium";
      const product = PRODUCTS.find(p => p.code === rd.productCode);
      const event = EVENTS[rd.productCode]?.[String(rd.month)];

      const detectedDate = new Date(MONTHS_START);
      detectedDate.setMonth(detectedDate.getMonth() + rd.month - 1 + 0); // detected at end of month

      alertsToInsert.push({
        productCode: rd.productCode,
        productName: product?.name ?? rd.productCode,
        reserveCategory: rd.reserveCategory,
        month: rd.month,
        monthLabel: getMonthLabel(rd.month),
        varianceDollars: rd.varianceDollars,
        variancePct: rd.variancePct,
        severity,
        status: "new" as const,
        detectedAt: detectedDate,
        eventType: event?.type ?? null,
        eventDescription: event?.description ?? null,
        rateChangeReason: event?.rateChangeReason ?? null,
        rateDriftType: event?.rateDriftType ?? null,
      });
    }
  }

  if (alertsToInsert.length > 0) {
    await db.insert(alertsTable).values(alertsToInsert);
    logger.info({ count: alertsToInsert.length }, "Alerts generated");
  }

  // Pre-seed prior quarter decisions so the user has historical context to navigate.
  // Approver is the VP — the multi-step trail (analyst review → analyst concur → VP approve)
  // is held in decision_reviews so the audit pack can render the full chain.
  await db.delete(reserveDecisionsTable);
  await db.insert(reserveDecisionsTable).values([
    {
      quarter: "2025-Q2",
      quarterLabel: "Q2 2025",
      action: "INCREASE",
      totalAdjustmentDollars: 13_043_414,
      netSalesImpactDollars: -13_043_414,
      rationale: "Keytruda 340B Chargebacks ran $13.0M over forecast in Jun 2025 driven by 340B covered entity expansion. Booked an additional accrual of $13.0M reducing Q2 net sales by the same amount.",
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
      rationale: "Ocrevus Medicaid Rebates exceeded forecast by $8.0M in Aug 2025 due to broader state Medicaid utilization. Booked $8.0M increase to Medicaid reserves; net sales lowered by $8.0M for Q3 close.",
      status: "APPROVED",
      approvedAt: new Date("2025-10-12T18:15:00Z"),
      approvedBy: "M. Chen, VP Finance",
    },
  ]);
  logger.info("Prior quarter decisions seeded");

  // ────────────────────────────────────────────────────────────────────────
  // Business events — the underlying real-world causes of the alerted
  // variances. Each event ties back to one or more alert rows by month +
  // product + category, and carries source/owner/evidence metadata that
  // auditors expect to see in the close-out evidence pack.
  // ────────────────────────────────────────────────────────────────────────
  await db.delete(businessEventsTable);

  // Resolve linked alert ids by querying alerts back out so the linkage stays
  // consistent with whatever the engine just generated.
  const findAlertId = async (productCode: string, reserveCategory: string, month: number) => {
    const [row] = await db
      .select({ id: alertsTable.id })
      .from(alertsTable)
      .where(and(
        eq(alertsTable.productCode, productCode),
        eq(alertsTable.reserveCategory, reserveCategory),
        eq(alertsTable.month, month),
      ));
    return row?.id;
  };

  const eventDefs = [
    {
      eventId: "BE-2025-CARD-001",
      eventType: "Contract Renegotiation",
      eventMonth: 22, // Oct 2025
      eventDateLabel: "October 1, 2025",
      productCode: "CARD",
      reserveCategory: "Commercial_Rebates",
      source: "Contract Master",
      sourceRef: "CTR-2024-CARD-01",
      description: "PBM commercial rebate Tier 2 amendment took effect. Eliquis moved from Tier-3 to Tier-2 preferred formulary. Rebate rate stepped from 14.0% to 17.9% with a retro true-up back to plan-year start, affecting roughly 60% of CARD commercial volume.",
      taggedBy: "K. Patel",
      taggedAtLabel: "8/14/2025",
      confidence: "High",
      isMethodologyChange: false,
      recurring: true,
    },
    {
      eventId: "BE-2025-CARD-002",
      eventType: "Statutory Catch-Up (Part D LIS)",
      eventMonth: 11, // Nov 2024
      eventDateLabel: "November 15, 2024",
      productCode: "CARD",
      reserveCategory: "Medicare_Part_D",
      source: "CMS Claim File",
      sourceRef: "CMS-PD-LIS-2024Q3-RETRO",
      description: "CMS released a delayed batch of Q3 2024 Part D Low-Income Subsidy claims, retro-attributing higher-utilization LIS members to plan-year start. Eliquis effective Part D rebate rate stepped from 6.0% to 7.4% on the resolved cohort.",
      taggedBy: "J. Lee",
      taggedAtLabel: "11/22/2024",
      confidence: "High",
      isMethodologyChange: false,
      recurring: false,
    },
    {
      eventId: "BE-2025-IMMU-001",
      eventType: "Pricing Strategy Change (Internal)",
      eventMonth: 23, // Nov 2025
      eventDateLabel: "November 1, 2025",
      productCode: "IMMU",
      reserveCategory: "Copay_Cards",
      source: "Internal Methodology Log",
      sourceRef: "ML-2025-IMMU-COPAY-01",
      description: "Dupixent copay program redesign raised the per-patient cap from $7K to $13K and removed income gating. Redemption rate jumped from 7.0% to 10.9% as commercially-insured patients enrolled at higher rates.",
      taggedBy: "R. Singh",
      taggedAtLabel: "9/2/2025",
      confidence: "High",
      isMethodologyChange: false,
      recurring: true,
    },
    {
      eventId: "BE-2025-ONCS-001",
      eventType: "Methodology Recalibration / Lag-Curve Update",
      eventMonth: 24, // Dec 2025
      eventDateLabel: "December 15, 2025",
      productCode: "ONCS",
      reserveCategory: "Medicaid_Rebates",
      source: "Internal Methodology Log",
      sourceRef: "ML-2025-ONCS-LAG-01",
      description: "Late-arriving Medicaid FFS claims for months 18–22 resolved at lower-than-accrued rates following the post-340B-surge conservative bias. Lag-curve assumption updated for prospective accruals; effective Keytruda Medicaid URA settled at 5.9% vs the 9.0% accrual carry.",
      taggedBy: "K. Patel",
      taggedAtLabel: "12/15/2025",
      confidence: "High",
      isMethodologyChange: true, // surfaced in Exec Summary methodology consistency callout
      recurring: false,
    },
    {
      // Recurring methodology change tagged in Q2 2025. This is what makes
      // the Q3 2025 audit pack carry an honest "methodology consistency"
      // disclosure (carry-forward effect from prior quarter).
      eventId: "BE-2025-IMMU-002",
      eventType: "Methodology Recalibration / Accrual Basis Change",
      eventMonth: 18, // Jun 2025 (Q2 2025)
      eventDateLabel: "June 1, 2025",
      productCode: "IMMU",
      reserveCategory: "Wholesaler_Fees",
      source: "Internal Methodology Log",
      sourceRef: "ML-2025-IMMU-WSF-Q2",
      description: "Dupixent wholesaler-fee accrual basis changed from invoice-date to ship-date recognition following the Q2 close-process review. Adjustment is recurring and carries forward into subsequent quarters until next methodology re-review.",
      taggedBy: "K. Patel",
      taggedAtLabel: "6/12/2025",
      confidence: "High",
      isMethodologyChange: true,
      recurring: true,
    },
    {
      eventId: "BE-2025-NEUR-001",
      eventType: "Statutory Recalculation (Best Price)",
      eventMonth: 20, // Aug 2025
      eventDateLabel: "August 1, 2025",
      productCode: "NEUR",
      reserveCategory: "Medicaid_Rebates",
      source: "Regulatory Filing",
      sourceRef: "FDA-OCREVUS-SPMS-EXP-2025",
      description: "FDA approved Ocrevus for secondary-progressive MS, triggering a Best Price recalculation under §1927(c)(1) that captured deeper specialty-payer discounts. Ocrevus URA stepped from 12.0% to 21.6% with a one-time true-up applied this period.",
      taggedBy: "J. Lee",
      taggedAtLabel: "8/8/2025",
      confidence: "High",
      isMethodologyChange: false,
      recurring: true,
    },
  ];

  const eventRows = [];
  for (const e of eventDefs) {
    const alertId = await findAlertId(e.productCode, e.reserveCategory, e.eventMonth);
    eventRows.push({
      ...e,
      linkedAlertIds: alertId ? String(alertId) : "",
    });
  }
  await db.insert(businessEventsTable).values(eventRows);
  logger.info({ count: eventRows.length }, "Business events seeded");

  // ────────────────────────────────────────────────────────────────────────
  // Multi-step approval trail — every approved quarter gets the same shape
  // (Sr Analyst recommends → Sr Analyst concurs → VP approves), reading as
  // enterprise governance instead of a single-approver startup pattern.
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
        comments: "Variance attribution reviewed. Drivers reconcile to underlying business events. Recommend VP approval.",
        reviewedAt: day1,
        sequence: 1,
      },
      {
        quarter,
        reviewerName: "J. Lee",
        reviewerRole: "Sr. Reserves Analyst — Federal",
        action: "CONCURRED",
        comments: "340B and Part D portions verified against CMS and contract data. Concur with recommended adjustment.",
        reviewedAt: day1b,
        sequence: 2,
      },
      {
        quarter,
        reviewerName: "M. Chen",
        reviewerRole: "VP Finance",
        action: "APPROVED",
        comments: "Approved for booking. Materiality threshold met; methodology disclosures in order.",
        reviewedAt: day3,
        sequence: 3,
      },
    ];
  });
  await db.insert(decisionReviewsTable).values(reviewRows);
  logger.info({ count: reviewRows.length }, "Decision review trail seeded");

  // ────────────────────────────────────────────────────────────────────────
  // Outcome Learning Agent — institutional memory. Each prior approved
  // decision gets a recorded outcome so the agent can score decision quality
  // and surface "what happened last time we faced a similar drift". Reset the
  // recommendation status overlay too so the demo starts from a clean slate.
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
      recommendation: "Rebaseline 340B chargeback rate +640bps and book $13.0M incremental accrual following HRSA covered-entity expansion.",
      approvedAction: "INCREASE",
      approvedAmountDollars: 13_043_414,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "July 14, 2025",
      actualOutcome: "Expanded covered-entity volume persisted through Q3-Q4. Realized 340B chargeback rate settled at 28.4% vs the 28.6% rebaselined assumption — the increase was warranted and held.",
      varianceAfterDecisionBps: -20,
      decisionQuality: "CORRECT",
      notes: "Sustained structural shift correctly identified as recurring. Reserve held within 20bps of rebaselined rate in the two quarters after the decision.",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      productCode: "NEUR",
      productName: "Ocrevus",
      reserveCategory: "Medicaid_Rebates",
      recommendation: "Book $8.0M incremental Medicaid reserve and rebaseline URA +960bps after FDA SPMS label expansion triggered a Best Price recalculation.",
      approvedAction: "INCREASE",
      approvedAmountDollars: 7_983_217,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "October 12, 2025",
      actualOutcome: "Best Price recalculation captured a one-time true-up that partially reversed in Q4 as utilization normalized. Realized Medicaid rate came in ~180bps below the rebaselined level — the accrual was modestly conservative.",
      varianceAfterDecisionBps: -180,
      decisionQuality: "OVER_RESERVED",
      notes: "Statutory true-up component should have been split from the recurring rate step; ~$1.3M of the accrual released the following quarter. Lesson: separate one-time true-ups from structural rate changes when sizing the reserve.",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      productCode: "CARD",
      productName: "Eliquis",
      reserveCategory: "Medicare_Part_D",
      recommendation: "Hold Part D rate; treat the Q3 2024 LIS retro catch-up as a non-recurring true-up rather than a rate change.",
      approvedAction: "NO_CHANGE",
      approvedAmountDollars: 0,
      approver: "M. Chen, VP Finance",
      approvalDateLabel: "October 12, 2025",
      actualOutcome: "Correct call — the LIS catch-up did not recur. Part D rate reverted to ~6.0% baseline within one month and no rebaseline was needed.",
      varianceAfterDecisionBps: 5,
      decisionQuality: "CORRECT",
      notes: "Good discrimination between a one-time statutory catch-up and a structural rate step. No over-reservation.",
    },
  ]);
  logger.info("Decision outcomes seeded");

  // Mark as seeded
  await db.delete(seededTable);
  await db.insert(seededTable).values({ done: true, version: SEED_VERSION });
  logger.info("Database seeding complete");
}
