import type {
  ProductRow,
  SalesRow,
  ChannelSalesRow,
  ReserveActualRow,
  ReserveForecastRow,
  BusinessEventRow,
  DataFileKey,
} from "./contract";
import { RATE_DRIFT_TYPES } from "./contract";

/**
 * Mock-data generator for the GTN Reserves Co-Pilot.
 * ------------------------------------------------------------------
 * Produces realistic, internally-consistent source data for 4 drugs over 24
 * months (Jan 2024 = month 1). This is a DEV TOOL: it emits the canonical CSV
 * input files (see `data/*.csv`) that the app then ingests. In production these
 * files are replaced by the customer's core ontology (via AIP) — the app does
 * not run this generator at runtime.
 *
 * Design that fixes the historical forecast inconsistency:
 *   - Reserve rates are NEVER stored. Only dollars are emitted. Every rate the
 *     app shows is derived by ingestion as accrued/gross or forecast/gross — so
 *     there is exactly one forecast number per product×category×month.
 *   - Forecast for an event-affected category is the STALE PLAN rate (the
 *     assumption never moved), so variance is a clean rate effect that matches
 *     the business-event narrative.
 *   - The flagship CARD (Eliquis) Commercial_Rebates drift is SUSTAINED across
 *     months 22-24: actual ~17.9%, forecast flat-stale 14.0% → +390bps.
 */

const MONTHS = 24;
const MONTHS_START = new Date(2024, 0, 1); // Jan 2024 = month 1

const PRODUCTS: ProductRow[] = [
  { code: "ONCS", name: "Keytruda", therapeutic_area: "Oncology", annual_cost_per_patient: 150000, primary_channels: "340B-heavy (~45%), Medicare, Commercial" },
  { code: "CARD", name: "Eliquis", therapeutic_area: "Cardiology", annual_cost_per_patient: 5000, primary_channels: "Commercial-heavy, Medicare Part D, some Medicaid" },
  { code: "NEUR", name: "Ocrevus", therapeutic_area: "Neurology", annual_cost_per_patient: 80000, primary_channels: "Mixed: Medicaid, Commercial, 340B" },
  { code: "IMMU", name: "Dupixent", therapeutic_area: "Immunology", annual_cost_per_patient: 60000, primary_channels: "Commercial-heavy, copay-card-heavy" },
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

const CHANNEL_MIX: Record<string, Record<string, number>> = {
  ONCS: { Commercial: 0.25, Medicaid_FFS: 0.05, Medicaid_MCO: 0.04, "340B": 0.45, Medicare_Part_D: 0.15, VA_DoD: 0.04, Cash: 0.02 },
  CARD: { Commercial: 0.45, Medicaid_FFS: 0.06, Medicaid_MCO: 0.07, "340B": 0.08, Medicare_Part_D: 0.28, VA_DoD: 0.04, Cash: 0.02 },
  NEUR: { Commercial: 0.32, Medicaid_FFS: 0.12, Medicaid_MCO: 0.13, "340B": 0.22, Medicare_Part_D: 0.12, VA_DoD: 0.05, Cash: 0.04 },
  IMMU: { Commercial: 0.55, Medicaid_FFS: 0.08, Medicaid_MCO: 0.09, "340B": 0.10, Medicare_Part_D: 0.10, VA_DoD: 0.05, Cash: 0.03 },
};

const BASE_RESERVE_RATES: Record<string, Record<string, number>> = {
  ONCS: { Medicaid_Rebates: 0.09, "340B_Chargebacks": 0.22, Commercial_Rebates: 0.06, Medicare_Part_D: 0.05, Copay_Cards: 0.02, Returns: 0.01, Wholesaler_Fees: 0.04, Prompt_Pay: 0.02 },
  CARD: { Medicaid_Rebates: 0.10, "340B_Chargebacks": 0.03, Commercial_Rebates: 0.14, Medicare_Part_D: 0.06, Copay_Cards: 0.03, Returns: 0.008, Wholesaler_Fees: 0.045, Prompt_Pay: 0.02 },
  NEUR: { Medicaid_Rebates: 0.12, "340B_Chargebacks": 0.10, Commercial_Rebates: 0.10, Medicare_Part_D: 0.04, Copay_Cards: 0.04, Returns: 0.012, Wholesaler_Fees: 0.04, Prompt_Pay: 0.02 },
  IMMU: { Medicaid_Rebates: 0.08, "340B_Chargebacks": 0.05, Commercial_Rebates: 0.18, Medicare_Part_D: 0.04, Copay_Cards: 0.07, Returns: 0.01, Wholesaler_Fees: 0.04, Prompt_Pay: 0.02 },
};

const PRODUCT_WAC: Record<string, number> = { ONCS: 12500, CARD: 417, NEUR: 6667, IMMU: 5000 };
const PRODUCT_BASE_UNITS: Record<string, number> = { ONCS: 16000, CARD: 900000, NEUR: 12000, IMMU: 18000 };

type RateDriftType = (typeof RATE_DRIFT_TYPES)[number];

/**
 * Unified event model. Each event ties a real-world cause to a specific
 * reserve-rate movement. `multipliers` shapes the generated actuals (category
 * rate × mult, plus optional channel_* mix shifts). `sustainedThrough` extends
 * the rate effect (and stale forecast) across multiple months for structural
 * drifts. Events with `multipliers === null` are CONTEXT events (carry-forward
 * methodology / catch-ups) that explain the period without a local rate spike.
 */
interface EventSpec {
  eventId: string;
  productCode: string;
  reserveCategory: string;
  eventMonth: number;
  sustainedThrough?: number;
  eventType: string;
  eventDateLabel: string;
  description: string;
  rateDriftType: RateDriftType;
  rateChangeReason: string;
  source: string;
  sourceRef: string;
  taggedBy: string;
  taggedAtLabel: string;
  confidence: "High" | "Medium" | "Low";
  isMethodologyChange: boolean;
  recurring: boolean;
  // null => context event (no local rate spike). Otherwise category/channel mults.
  multipliers: Record<string, number> | null;
}

const EVENTS: EventSpec[] = [
  // ── ONCS (Keytruda) ──────────────────────────────────────────────────────
  {
    eventId: "BE-2024-ONCS-001", productCode: "ONCS", reserveCategory: "340B_Chargebacks", eventMonth: 9,
    eventType: "Specialty Pharmacy Chargeback Catch-Up", eventDateLabel: "September 30, 2024",
    description: "Specialty pharmacy 340B chargeback claims for Q1–Q2 2024 batch-resolved in Sep with higher-than-modeled covered-entity attribution. Retro true-up against Keytruda 340B reserve.",
    rateDriftType: "UTILIZATION",
    rateChangeReason: "Specialty 340B contract pharmacies submitted late chargeback claims for Q1–Q2 2024 that batch-resolved in Sep. Forecast assumed 22.0% effective chargeback rate; resolved attribution lifted the realized rate to ~26.0% on the catch-up cohort, generating a one-time retro true-up.",
    source: "Specialty Pharmacy 340B File", sourceRef: "SP340B-2024Q1Q2-RETRO", taggedBy: "J. Lee", taggedAtLabel: "10/5/2024",
    confidence: "High", isMethodologyChange: false, recurring: false,
    multipliers: { "340B_Chargebacks": 1.18 },
  },
  {
    eventId: "BE-2025-ONCS-002", productCode: "ONCS", reserveCategory: "340B_Chargebacks", eventMonth: 18,
    eventType: "340B Covered Entity Expansion", eventDateLabel: "June 1, 2025",
    description: "340B covered entity expansion drove an ~18% unit surge in the 340B channel. Reserve accrual ran ~$13M over forecast due to higher-than-expected CE participation and contract-pharmacy volume growth.",
    rateDriftType: "STATUTORY",
    rateChangeReason: "HRSA approved 340B eligibility for two new oncology-focused health-system CEs that dispense Keytruda. Forecast held the chargeback rate at 22.0%; the new sites bill at deeper sub-ceiling 340B prices, lifting Keytruda's effective chargeback rate to 27.7%.",
    source: "HRSA 340B OPAIS", sourceRef: "HRSA-CE-EXP-2025-ONCS", taggedBy: "K. Patel", taggedAtLabel: "6/10/2025",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { "340B_Chargebacks": 1.26, channel_340B: 1.18 },
  },
  {
    eventId: "BE-2025-ONCS-001", productCode: "ONCS", reserveCategory: "Medicaid_Rebates", eventMonth: 24,
    eventType: "Methodology Recalibration / Lag-Curve Update", eventDateLabel: "December 15, 2025",
    description: "Late-arriving Medicaid FFS claims for months 18–22 resolved at lower-than-accrued rates following the post-340B-surge conservative bias. Lag-curve assumption updated for prospective accruals; effective Keytruda Medicaid URA settled at 5.9% vs the 9.0% accrual carry.",
    rateDriftType: "METHODOLOGY",
    rateChangeReason: "Forecast held Keytruda Medicaid URA at the post-340B-surge conservative rate of 9.0%; state Medicaid utilization on the oncology indication normalized in Q4 and the effective rate settled at 5.9% — favorable true-up against the conservative-bias over-accrual.",
    source: "Internal Methodology Log", sourceRef: "ML-2025-ONCS-LAG-01", taggedBy: "K. Patel", taggedAtLabel: "12/15/2025",
    confidence: "High", isMethodologyChange: true, recurring: false,
    multipliers: { Medicaid_Rebates: 0.65 },
  },
  // ── CARD (Eliquis) ───────────────────────────────────────────────────────
  {
    eventId: "BE-2025-CARD-001", productCode: "CARD", reserveCategory: "Commercial_Rebates", eventMonth: 22, sustainedThrough: 24,
    eventType: "Contract Renegotiation", eventDateLabel: "October 1, 2025",
    description: "PBM commercial rebate Tier-2 amendment took effect. Eliquis moved from Tier-3 to Tier-2 preferred formulary. Rebate rate stepped from 14.0% to 17.9% with a retro true-up back to plan-year start, affecting roughly 60% of CARD commercial volume. Effect is structural and persists.",
    rateDriftType: "CONTRACT",
    rateChangeReason: "PBM Tier-2 formulary amendment moved Eliquis from Tier-3 to Tier-2 preferred. The forecast held the standing 14.0% commercial rebate plan rate; the negotiated tier change lifted the effective commercial rebate rate to 17.9% (+390bps), sustained from Oct 2025 onward.",
    source: "Contract Master", sourceRef: "CTR-2024-CARD-01", taggedBy: "K. Patel", taggedAtLabel: "8/14/2025",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { Commercial_Rebates: 1.279 },
  },
  {
    eventId: "BE-2025-CARD-003", productCode: "CARD", reserveCategory: "Commercial_Rebates", eventMonth: 16,
    eventType: "Forecast Methodology Bias (Specialty Mix)", eventDateLabel: "April 30, 2025",
    description: "Q1 2025 PBM commercial rebate claims came in higher than the retail-pharmacy-weighted forecast model anticipated. Specialty pharmacy spend on Eliquis ran ~10% above plan, producing a one-time commercial rebate true-up. Non-recurring once the mix assumption is corrected.",
    rateDriftType: "METHODOLOGY",
    rateChangeReason: "Eliquis's commercial rebate forecast model is built on a retail-pharmacy-weighted specialty mix. Q1 2025 actual specialty-pharmacy claims came in ~10% higher than that mix assumption — under-accruing the deeper specialty-tier rebates and lifting Eliquis's effective commercial rebate rate from 14.0% to 15.4% on a true-up basis.",
    source: "PBM Claims Feed", sourceRef: "PBM-CARD-2025Q1-TRUEUP", taggedBy: "J. Lee", taggedAtLabel: "5/8/2025",
    confidence: "Medium", isMethodologyChange: true, recurring: false,
    multipliers: { Commercial_Rebates: 1.10 },
  },
  {
    eventId: "BE-2024-CARD-002", productCode: "CARD", reserveCategory: "Medicare_Part_D", eventMonth: 11,
    eventType: "Statutory Catch-Up (Part D LIS)", eventDateLabel: "November 15, 2024",
    description: "CMS released a delayed batch of Q3 2024 Part D Low-Income Subsidy claims, retro-attributing higher-utilization LIS members to plan-year start. Eliquis effective Part D rebate rate stepped from 6.0% to 7.4% on the resolved cohort. Non-recurring.",
    rateDriftType: "STATUTORY",
    rateChangeReason: "CMS released delayed Q3 2024 Part D LIS claims attributing higher-utilization members to plan-year start. Forecast held the 6.0% Part D rate; the resolved cohort lifted the effective rate to 7.4% as a one-time catch-up that did not recur.",
    source: "CMS Claim File", sourceRef: "CMS-PD-LIS-2024Q3-RETRO", taggedBy: "J. Lee", taggedAtLabel: "11/22/2024",
    confidence: "High", isMethodologyChange: false, recurring: false,
    multipliers: { Medicare_Part_D: 1.23 },
  },
  // ── NEUR (Ocrevus) ───────────────────────────────────────────────────────
  {
    eventId: "BE-2025-NEUR-002", productCode: "NEUR", reserveCategory: "Medicaid_Rebates", eventMonth: 14,
    eventType: "Medicaid Managed-Care Mix Shift", eventDateLabel: "February 1, 2025",
    description: "Texas Medicaid managed-care expansion shifted ~6% of Ocrevus commercial volume into the Medicaid MCO channel. Deeper supplemental rebates lifted the blended Medicaid rebate rate ~2.4 ppt.",
    rateDriftType: "MIX",
    rateChangeReason: "Texas Medicaid managed-care expansion (effective 1/1/2025) moved ~6% of Ocrevus's commercial volume into the Medicaid MCO channel. State supplemental rebates on the MCO book ride deeper than the federal URA floor — Ocrevus's blended Medicaid rebate rate stepped from 12.0% to 14.4% as the channel mix re-weighted.",
    source: "State Medicaid Bulletin", sourceRef: "TX-MCO-EXP-2025", taggedBy: "J. Lee", taggedAtLabel: "2/12/2025",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { Medicaid_Rebates: 1.20, channel_Medicaid_MCO: 1.30, channel_Commercial: 0.94 },
  },
  {
    eventId: "BE-2025-NEUR-001", productCode: "NEUR", reserveCategory: "Medicaid_Rebates", eventMonth: 20,
    eventType: "Statutory Recalculation (Best Price)", eventDateLabel: "August 1, 2025",
    description: "FDA approval of a new neurological indication drove a Medicaid utilization increase. FDA approved Ocrevus for secondary-progressive MS, triggering a Best Price recalculation under §1927(c)(1) that captured deeper specialty-payer discounts. Ocrevus URA stepped from 12.0% to 21.0% with a one-time true-up applied this period.",
    rateDriftType: "STATUTORY",
    rateChangeReason: "FDA approved Ocrevus for secondary-progressive MS, triggering a Best Price recalculation under §1927(c)(1) that captured deeper specialty-payer discounts. Ocrevus's URA stepped from 12.0% to 21.0% with a one-time true-up applied this period.",
    source: "Regulatory Filing", sourceRef: "FDA-OCREVUS-SPMS-EXP-2025", taggedBy: "J. Lee", taggedAtLabel: "8/8/2025",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { Medicaid_Rebates: 1.75, channel_Medicaid_FFS: 1.25, channel_Medicaid_MCO: 1.25 },
  },
  // ── IMMU (Dupixent) ──────────────────────────────────────────────────────
  {
    eventId: "BE-2024-IMMU-003", productCode: "IMMU", reserveCategory: "Wholesaler_Fees", eventMonth: 12,
    eventType: "Wholesaler DSA Renegotiation", eventDateLabel: "December 1, 2024",
    description: "Big-3 wholesaler renegotiated distribution service fees mid-Q4. Dupixent's wholesaler fee rate stepped up ~1.6 ppt with retroactive credit notes against Q4 invoices.",
    rateDriftType: "CONTRACT",
    rateChangeReason: "Mid-Q4 2024 distribution-service-agreement renegotiation with the Big-3 wholesalers added new fee-for-service line items (cold-chain handling, EDI surcharge). Dupixent's wholesaler fee rate stepped from 4.0% to 5.6%, applied retroactively against Q4 invoices via credit notes.",
    source: "Contract Master", sourceRef: "DSA-2024-IMMU-BIG3", taggedBy: "R. Singh", taggedAtLabel: "12/9/2024",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { Wholesaler_Fees: 1.40 },
  },
  {
    eventId: "BE-2025-IMMU-002", productCode: "IMMU", reserveCategory: "Wholesaler_Fees", eventMonth: 18,
    eventType: "Methodology Recalibration / Accrual Basis Change", eventDateLabel: "June 1, 2025",
    description: "Dupixent wholesaler-fee accrual basis changed from invoice-date to ship-date recognition following the Q2 close-process review. Adjustment is recurring and carries forward into subsequent quarters until next methodology re-review.",
    rateDriftType: "METHODOLOGY",
    rateChangeReason: "Q2 close-process review changed Dupixent wholesaler-fee recognition from invoice-date to ship-date basis. The change is a recurring methodology adjustment that carries forward; forecast methodology updated prospectively.",
    source: "Internal Methodology Log", sourceRef: "ML-2025-IMMU-WSF-Q2", taggedBy: "K. Patel", taggedAtLabel: "6/12/2025",
    confidence: "High", isMethodologyChange: true, recurring: true,
    multipliers: null,
  },
  {
    eventId: "BE-2025-IMMU-001", productCode: "IMMU", reserveCategory: "Copay_Cards", eventMonth: 23,
    eventType: "Copay Program Redesign", eventDateLabel: "November 1, 2025",
    description: "Copay assistance program raised the maximum benefit cap and expanded eligibility. Redemption rate increased ~30%, driving an unfavorable variance vs forecast. Higher commercial pull-through expected to follow.",
    rateDriftType: "PROGRAM",
    rateChangeReason: "Dupixent copay program redesign raised the per-patient cap from $7K to $13K and removed income gating. Redemption rate on Dupixent jumped from 7.0% to 10.9% as commercially-insured patients enrolled at higher rates.",
    source: "Internal Methodology Log", sourceRef: "ML-2025-IMMU-COPAY-01", taggedBy: "R. Singh", taggedAtLabel: "9/2/2025",
    confidence: "High", isMethodologyChange: false, recurring: true,
    multipliers: { Copay_Cards: 1.55 },
  },
];

// Deterministic PRNG so committed CSVs are stable across regenerations.
function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0x100000000;
  };
}
function jitter(value: number, pct: number, rng: () => number): number {
  return value * (1 + (rng() - 0.5) * 2 * pct);
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Returns the active rate-spike event (if any) for a product/category/month,
 *  honoring sustainedThrough spans. */
function activeRateEvent(productCode: string, category: string, month: number): EventSpec | undefined {
  return EVENTS.find(
    (e) =>
      e.productCode === productCode &&
      e.reserveCategory === category &&
      e.multipliers !== null &&
      e.multipliers[category] !== undefined &&
      month >= e.eventMonth &&
      month <= (e.sustainedThrough ?? e.eventMonth),
  );
}

/** Returns active channel multipliers for a product/month from any event. */
function activeChannelMults(productCode: string, month: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of EVENTS) {
    if (e.productCode !== productCode || e.multipliers === null) continue;
    if (month < e.eventMonth || month > (e.sustainedThrough ?? e.eventMonth)) continue;
    for (const [k, v] of Object.entries(e.multipliers)) {
      if (k.startsWith("channel_")) out[k.replace("channel_", "")] = v;
    }
  }
  return out;
}

export interface GeneratedData {
  products: ProductRow[];
  sales: SalesRow[];
  channel_sales: ChannelSalesRow[];
  reserve_actuals: ReserveActualRow[];
  reserve_forecast: ReserveForecastRow[];
  business_events: BusinessEventRow[];
}

export function generateAllData(): GeneratedData {
  const rng = seededRng(42);

  const sales: SalesRow[] = [];
  const channel_sales: ChannelSalesRow[] = [];
  const reserve_actuals: ReserveActualRow[] = [];
  const reserve_forecast: ReserveForecastRow[] = [];

  for (const product of PRODUCTS) {
    const code = product.code;
    const baseWac = PRODUCT_WAC[code];
    const baseUnits = PRODUCT_BASE_UNITS[code];
    const channelMix = CHANNEL_MIX[code];
    const baseRates = BASE_RESERVE_RATES[code];

    for (let month = 1; month <= MONTHS; month++) {
      const wac = baseWac * Math.pow(1.0025, month - 1);
      const units = baseUnits * Math.pow(1.004, month - 1) * jitter(1, 0.03, rng);
      const grossSalesDollars = units * wac;

      sales.push({
        product_code: code,
        month,
        gross_sales_units: round2(units),
        wac: round2(wac),
        gross_sales_dollars: round2(grossSalesDollars),
      });

      // Channel mix with event-driven shifts, renormalized to 100%.
      const adjustedMix = { ...channelMix };
      const chMults = activeChannelMults(code, month);
      if (Object.keys(chMults).length > 0) {
        for (const [ch, mult] of Object.entries(chMults)) {
          if (adjustedMix[ch] !== undefined) adjustedMix[ch] = Math.min(1, adjustedMix[ch] * mult);
        }
        const total = Object.values(adjustedMix).reduce((a, b) => a + b, 0);
        for (const ch of Object.keys(adjustedMix)) adjustedMix[ch] = adjustedMix[ch] / total;
      }
      for (const channel of CHANNELS) {
        const mixPct = adjustedMix[channel] ?? 0;
        const channelUnits = units * mixPct;
        channel_sales.push({
          product_code: code,
          month,
          channel,
          units: round2(channelUnits),
          dollars: round2(channelUnits * wac),
        });
      }

      // Reserve actuals + forecast per category.
      for (const cat of RESERVE_CATEGORIES) {
        const baseRate = baseRates[cat] ?? 0.02;
        const event = activeRateEvent(code, cat, month);

        let actualRate: number;
        let forecastRate: number;
        if (event && event.multipliers) {
          // Realized rate moves to plan × mult; crisp (low jitter) so the
          // demo story reads cleanly. Forecast stays at the STALE PLAN rate.
          actualRate = baseRate * event.multipliers[cat] * jitter(1, 0.003, rng);
          forecastRate = baseRate;
        } else {
          actualRate = baseRate * jitter(1, 0.04, rng);
          // Normal months: forecast is close to actual with small sub-threshold error.
          forecastRate = actualRate / (1 + (rng() - 0.5) * 0.06);
        }

        const accrued = grossSalesDollars * actualRate;
        const forecast = grossSalesDollars * forecastRate;

        const lagMonths = cat === "Medicaid_Rebates" ? 6 : cat === "340B_Chargebacks" ? 3 : 2;
        const actualPaid = month > lagMonths ? accrued * jitter(1, 0.02, rng) : 0;

        reserve_actuals.push({
          product_code: code,
          month,
          reserve_category: cat,
          accrued_dollars: round2(accrued),
          actual_paid_dollars: round2(actualPaid),
        });
        reserve_forecast.push({
          product_code: code,
          month,
          reserve_category: cat,
          forecast_dollars: round2(forecast),
        });
      }
    }
  }

  const business_events: BusinessEventRow[] = EVENTS.map((e) => ({
    event_id: e.eventId,
    event_type: e.eventType,
    event_month: e.eventMonth,
    event_date_label: e.eventDateLabel,
    product_code: e.productCode,
    reserve_category: e.reserveCategory,
    source: e.source,
    source_ref: e.sourceRef,
    description: e.description,
    rate_drift_type: e.rateDriftType,
    rate_change_reason: e.rateChangeReason,
    tagged_by: e.taggedBy,
    tagged_at_label: e.taggedAtLabel,
    confidence: e.confidence,
    is_methodology_change: e.isMethodologyChange,
    recurring: e.recurring,
  }));

  return { products: PRODUCTS, sales, channel_sales, reserve_actuals, reserve_forecast, business_events };
}

export { MONTHS_START, MONTHS };

/** Column order per file for stable CSV output. */
export const FILE_COLUMNS: Record<DataFileKey, string[]> = {
  products: ["code", "name", "therapeutic_area", "annual_cost_per_patient", "primary_channels"],
  sales: ["product_code", "month", "gross_sales_units", "wac", "gross_sales_dollars"],
  channel_sales: ["product_code", "month", "channel", "units", "dollars"],
  reserve_actuals: ["product_code", "month", "reserve_category", "accrued_dollars", "actual_paid_dollars"],
  reserve_forecast: ["product_code", "month", "reserve_category", "forecast_dollars"],
  business_events: [
    "event_id", "event_type", "event_month", "event_date_label", "product_code", "reserve_category",
    "source", "source_ref", "description", "rate_drift_type", "rate_change_reason",
    "tagged_by", "tagged_at_label", "confidence", "is_methodology_change", "recurring",
  ],
};
