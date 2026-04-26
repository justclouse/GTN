import { db } from "@workspace/db";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
  alertsTable,
  reserveDecisionsTable,
  seededTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

const PRODUCTS = [
  {
    code: "ONCS",
    name: "Oncosure",
    therapeuticArea: "Oncology",
    annualCostPerPatient: 150000,
    primaryChannels: "340B-heavy (~45%), Medicare, Commercial",
  },
  {
    code: "CARD",
    name: "Cardiolex",
    therapeuticArea: "Cardiology",
    annualCostPerPatient: 5000,
    primaryChannels: "Commercial-heavy, Medicare Part D, some Medicaid",
  },
  {
    code: "NEUR",
    name: "Neurovance",
    therapeuticArea: "Neurology",
    annualCostPerPatient: 80000,
    primaryChannels: "Mixed: Medicaid, Commercial, 340B",
  },
  {
    code: "IMMU",
    name: "Immunoboost",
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

const EVENTS: Record<string, Record<string, {type: string; description: string; rateDriftType: RateDriftType; rateChangeReason: string; multipliers: Record<string, number>}>> = {
  ONCS: {
    "18": {
      type: "340B Covered Entity Expansion",
      description: "Month 18: 340B covered entity expansion drove 18% unit surge in 340B channel. Reserve accrual up ~$12M vs forecast due to higher-than-expected CE participation and contract pharmacy volume growth.",
      rateDriftType: "STATUTORY",
      rateChangeReason: "HRSA approved 340B eligibility for two new oncology-focused health-system CEs that dispense ONCS. Forecast held the chargeback rate at 22.0%; the new sites bill at deeper sub-ceiling 340B prices, lifting ONCS's effective chargeback rate to 28.6%.",
      // Calibrated: 1.30x on 340B chargebacks → ~$12M variance at Keytruda-scale gross
      multipliers: { "340B_Chargebacks": 1.30, channel_340B: 1.18 }
    },
    "24": {
      type: "Medicaid True-Up",
      description: "Month 24: Late-arriving Medicaid claims from months 18–22 resolved positively. $6M favorable true-up as actual utilization came in below conservative accrual assumptions set post-340B surge.",
      rateDriftType: "METHODOLOGY",
      rateChangeReason: "Forecast held ONCS Medicaid URA at the post-340B-surge conservative rate of 9.0%; state Medicaid utilization on the oncology indication normalized in Q4 and the effective rate settled at 5.9% — favorable true-up against the conservative-bias over-accrual.",
      // Favorable: accrued below forecast, ~-$6M
      multipliers: { Medicaid_Rebates: 0.65 }
    }
  },
  NEUR: {
    "20": {
      type: "Label Expansion - Medicaid Surge",
      description: "Month 20: FDA approval of new neurological indication drove 25% Medicaid utilization increase. Higher-acuity patients in Medicaid channel; reserve up ~$8M above forecast. URA recalculation pending.",
      rateDriftType: "STATUTORY",
      rateChangeReason: "FDA approved NEUR for secondary-progressive MS, triggering a Best Price recalculation under §1927(c)(1) that captured deeper specialty-payer discounts. NEUR's URA stepped from 12.0% to 21.6% with a one-time true-up applied this period.",
      // 1.80x on Medicaid rebates → ~$8M variance at Ocrevus-scale gross
      multipliers: { Medicaid_Rebates: 1.80, channel_Medicaid_FFS: 1.25, channel_Medicaid_MCO: 1.25 }
    }
  },
  CARD: {
    "22": {
      type: "PBM Contract Renewal",
      description: "Month 22: Commercial rebate rate stepped up from 28% to 34% following PBM contract renewal for preferred formulary tier access. One-time true-up of prior months included. Estimated ~$15M incremental reserve.",
      rateDriftType: "CONTRACT",
      rateChangeReason: "PBM contract amendment moved CARD from Tier-3 to Tier-2 preferred formulary status effective 1/1. CARD's commercial rebate rate stepped from 14.0% to 17.9% with a retro true-up back to plan-year start.",
      // 1.28x on commercial rebates → ~$15M variance at Eliquis-scale gross
      multipliers: { Commercial_Rebates: 1.28 }
    }
  },
  IMMU: {
    "23": {
      type: "Copay Program Redesign",
      description: "Month 23: Copay assistance program raised maximum benefit cap and expanded eligibility. Redemption rate increased ~30%, driving ~$4M unfavorable variance vs forecast. Higher commercial pull-through expected to follow.",
      rateDriftType: "PROGRAM",
      rateChangeReason: "IMMU copay program redesign raised the per-patient cap from $7K to $13K and removed income gating. Redemption rate on IMMU jumped from 7.0% to 10.9% as commercially-insured patients enrolled at higher rates.",
      // 1.55x on copay cards → ~$4M variance at Dupixent-scale gross
      multipliers: { Copay_Cards: 1.55 }
    }
  }
};

export async function seedDatabase(): Promise<void> {
  const existing = await db.select().from(seededTable).limit(1);
  if (existing.length > 0 && existing[0].done) {
    logger.info("Database already seeded, skipping");
    return;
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
        const forecastError = event?.multipliers?.[cat] ? (event.multipliers[cat] as number - 1) * 0.85 : (rng() - 0.5) * 0.06;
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

  // Pre-seed prior quarter decisions so the user has historical context to navigate
  await db.delete(reserveDecisionsTable);
  await db.insert(reserveDecisionsTable).values([
    {
      quarter: "2025-Q2",
      quarterLabel: "Q2 2025",
      action: "INCREASE",
      totalAdjustmentDollars: 13_043_414,
      netSalesImpactDollars: -13_043_414,
      rationale: "ONCS 340B Chargebacks ran $13.0M over forecast in Jun 2025 driven by 340B covered entity expansion. Booked an additional accrual of $13.0M reducing Q2 net sales by the same amount.",
      status: "APPROVED",
      approvedAt: new Date("2025-07-14T16:30:00Z"),
      approvedBy: "Jane Doe",
    },
    {
      quarter: "2025-Q3",
      quarterLabel: "Q3 2025",
      action: "INCREASE",
      totalAdjustmentDollars: 7_983_217,
      netSalesImpactDollars: -7_983_217,
      rationale: "NEUR Medicaid Rebates exceeded forecast by $8.0M in Aug 2025 due to broader state Medicaid utilization. Booked $8.0M increase to Medicaid reserves; net sales lowered by $8.0M for Q3 close.",
      status: "APPROVED",
      approvedAt: new Date("2025-10-12T18:15:00Z"),
      approvedBy: "Jane Doe",
    },
  ]);
  logger.info("Prior quarter decisions seeded");

  // Mark as seeded
  await db.delete(seededTable);
  await db.insert(seededTable).values({ done: true });
  logger.info("Database seeding complete");
}
