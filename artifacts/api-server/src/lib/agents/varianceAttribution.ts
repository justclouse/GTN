import { db } from "@workspace/db";
import { alertsTable } from "@workspace/db";
import { gte, lte, and, eq } from "drizzle-orm";
import { computeDecomposition, type VarianceDecomposition } from "../decomposition";
import {
  type DataSnapshot,
  type Confidence,
  monthToQuarter,
  quarterToMonthRange,
  categoryLabel,
  formatDollars,
} from "./shared";

// ──────────────────────────────────────────────────────────────────────────
// Variance Attribution Agent — turns each material alert into a structured,
// human-readable narrative by running the deterministic decomposition engine.
// Primary driver, secondary drivers, and offsets are derived from the same
// signed effects, so the prose always reconciles to the math.
// ──────────────────────────────────────────────────────────────────────────

const DRIVER_LABELS: Record<keyof VarianceDecomposition, string> = {
  volumeEffect: "Volume change (units)",
  priceEffect: "Price change (WAC)",
  channelMixEffect: "Channel mix shift",
  rateEffect: "Reserve rate change",
  timingEffect: "Timing of payments",
  totalVariance: "",
};

const DRIVER_KEYS: Array<keyof VarianceDecomposition> = [
  "volumeEffect",
  "priceEffect",
  "channelMixEffect",
  "rateEffect",
  "timingEffect",
];

export interface DriverShare {
  key: keyof VarianceDecomposition;
  label: string;
  dollars: number;
  pctOfTotal: number;
}

export interface VarianceAttribution {
  alertId: number;
  productCode: string;
  productName: string;
  reserveCategory: string;
  reserveCategoryLabel: string;
  monthLabel: string;
  quarter: string;
  severity: string;
  totalVarianceDollars: number;
  variancePct: number;
  primaryDriver: DriverShare;
  secondaryDrivers: DriverShare[];
  offsets: DriverShare[]; // drivers pushing the opposite way
  whatHappened: string;
  financeInterpretation: string;
  recommendedFollowUp: string;
  confidence: Confidence;
  rateChangeReason: string | null;
  rateDriftType: string | null;
}

function shares(decomp: VarianceDecomposition): DriverShare[] {
  const total = Math.abs(decomp.totalVariance) || 1;
  return DRIVER_KEYS.map((k) => ({
    key: k,
    label: DRIVER_LABELS[k],
    dollars: decomp[k],
    pctOfTotal: (decomp[k] / total) * 100,
  }));
}

function deriveConfidence(primary: DriverShare): Confidence {
  const absPct = Math.abs(primary.pctOfTotal);
  if (absPct >= 60) return "High";
  if (absPct >= 35) return "Medium";
  return "Low";
}

async function attributeAlert(
  alert: typeof alertsTable.$inferSelect,
): Promise<VarianceAttribution> {
  const decomp = await computeDecomposition(alert.productCode, alert.reserveCategory, alert.month);
  const allShares = shares(decomp).sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));
  const totalSign = Math.sign(decomp.totalVariance) || 1;
  const primary = allShares[0];
  const sameDir = allShares.filter((s) => Math.sign(s.dollars) === totalSign && s.key !== primary.key && Math.abs(s.dollars) >= 100_000);
  const offsets = allShares.filter((s) => Math.sign(s.dollars) !== totalSign && Math.abs(s.dollars) >= 100_000);

  const dirWord = decomp.totalVariance > 0 ? "above" : "below";
  const catLabel = categoryLabel(alert.reserveCategory);
  const whatHappened = `${alert.productName} ${catLabel} came in ${formatDollars(Math.abs(alert.varianceDollars))} ${dirWord} forecast in ${alert.monthLabel} (${alert.variancePct.toFixed(1)}%). The largest single driver is ${primary.label.toLowerCase()} at ${formatDollars(primary.dollars)} (${Math.abs(primary.pctOfTotal).toFixed(0)}% of the move).`;

  const secondaryPhrase = sameDir.length
    ? `, reinforced by ${sameDir.map((s) => `${s.label.toLowerCase()} (${formatDollars(s.dollars)})`).join(" and ")}`
    : "";
  const offsetPhrase = offsets.length
    ? ` Partially offset by ${offsets.map((s) => `${s.label.toLowerCase()} (${formatDollars(s.dollars)})`).join(" and ")}.`
    : "";
  const financeInterpretation = `The variance is concentrated in ${primary.label.toLowerCase()}${secondaryPhrase}.${offsetPhrase}`;

  let recommendedFollowUp: string;
  if (primary.key === "rateEffect") {
    recommendedFollowUp = alert.rateChangeReason
      ? `Rate-driven (${alert.rateDriftType?.toLowerCase() ?? "rate"}): ${alert.rateChangeReason} — check the Rate Adjustment Agent for a rebaseline recommendation.`
      : `Rate-driven — confirm whether the rate move is structural and review in the Rate Adjustment Agent.`;
  } else if (primary.key === "volumeEffect" || primary.key === "priceEffect") {
    recommendedFollowUp = `Demand-driven (${primary.label.toLowerCase()}) — validate against the latest sales forecast; reserve rate likely unchanged.`;
  } else if (primary.key === "timingEffect") {
    recommendedFollowUp = `Timing-driven — likely a payment-lag true-up that reverses; confirm before adjusting the reserve.`;
  } else {
    recommendedFollowUp = `Channel-mix-driven — review the channel split; a sustained mix shift may warrant a blended-rate update.`;
  }

  return {
    alertId: alert.id,
    productCode: alert.productCode,
    productName: alert.productName,
    reserveCategory: alert.reserveCategory,
    reserveCategoryLabel: catLabel,
    monthLabel: alert.monthLabel,
    quarter: monthToQuarter(alert.month).quarter,
    severity: alert.severity,
    totalVarianceDollars: alert.varianceDollars,
    variancePct: alert.variancePct,
    primaryDriver: primary,
    secondaryDrivers: sameDir,
    offsets,
    whatHappened,
    financeInterpretation,
    recommendedFollowUp,
    confidence: deriveConfidence(primary),
    rateChangeReason: alert.rateChangeReason ?? null,
    rateDriftType: alert.rateDriftType ?? null,
  };
}

/** Attribute all alerts in a quarter (defaults to the current quarter). */
export async function buildVarianceAttributions(
  snap: DataSnapshot,
  quarter?: string,
): Promise<VarianceAttribution[]> {
  const q = quarter ?? monthToQuarter(snap.latestMonth).quarter;
  const range = quarterToMonthRange(q);
  if (!range) return [];
  const alerts = await db
    .select()
    .from(alertsTable)
    .where(and(gte(alertsTable.month, range.startMonth), lte(alertsTable.month, range.endMonth)));
  const sorted = [...alerts].sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars));
  const out: VarianceAttribution[] = [];
  for (const a of sorted) out.push(await attributeAlert(a));
  return out;
}

export async function getAttributionForAlert(alertId: number): Promise<VarianceAttribution | null> {
  const [alert] = await db.select().from(alertsTable).where(eq(alertsTable.id, alertId));
  if (!alert) return null;
  return attributeAlert(alert);
}
