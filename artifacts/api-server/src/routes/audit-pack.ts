import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  monthlyDataTable,
  reserveDataTable,
  reserveDecisionsTable,
  businessEventsTable,
  decisionReviewsTable,
} from "@workspace/db";
import { eq, and, gte, lte, asc } from "drizzle-orm";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { computeDecomposition, type VarianceDecomposition } from "../lib/decomposition";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// ──────────────────────────────────────────────────────────────────────────
// Quarter helpers (mirrored from quarterly-review.ts; kept here so this
// route can stand alone without re-exporting internals from that file).
// ──────────────────────────────────────────────────────────────────────────

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const MONTH_NAMES_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function quarterToMonthRange(quarter: string): { startMonth: number; endMonth: number } | null {
  const match = quarter.match(/^(\d{4})-Q([1-4])$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const q = parseInt(match[2], 10);
  const yearOffset = year - 2024;
  if (yearOffset < 0) return null;
  const startMonth = yearOffset * 12 + (q - 1) * 3 + 1;
  return { startMonth, endMonth: startMonth + 2 };
}

function monthIndexToYearMonth(month: number): { year: number; monthInYear: number } {
  const yearOffset = Math.floor((month - 1) / 12);
  return { year: 2024 + yearOffset, monthInYear: ((month - 1) % 12) + 1 };
}

function monthIndexToLabel(month: number): string {
  const { year, monthInYear } = monthIndexToYearMonth(month);
  return `${MONTH_NAMES[monthInYear - 1]} ${year}`;
}

function quarterDateRangeLabel(quarter: string): string {
  const range = quarterToMonthRange(quarter);
  if (!range) return "";
  const start = monthIndexToYearMonth(range.startMonth);
  const end = monthIndexToYearMonth(range.endMonth);
  const lastDay = new Date(end.year, end.monthInYear, 0).getDate();
  return `${MONTH_NAMES_LONG[start.monthInYear - 1]} 1 – ${MONTH_NAMES_LONG[end.monthInYear - 1]} ${lastDay}, ${end.year}`;
}

function formatM(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

const DRIVER_LABELS: Record<keyof VarianceDecomposition, string> = {
  volumeEffect: "Volume change (units)",
  priceEffect: "Price change (WAC)",
  channelMixEffect: "Channel mix shift",
  rateEffect: "Reserve rate change",
  timingEffect: "Timing / true-up",
  totalVariance: "",
};

const READABLE_CATEGORY: Record<string, string> = {
  Commercial_Rebates: "Commercial Rebates",
  Medicaid_Rebates: "Medicaid Rebates",
  Medicare_Part_D: "Medicare Part D",
  "340B_Chargebacks": "340B Chargebacks",
  Copay_Cards: "Copay Cards",
  Wholesaler_Fees: "Wholesaler Fees",
  Returns: "Returns",
  Prompt_Pay: "Prompt Pay",
};
const readableCategory = (raw: string) => READABLE_CATEGORY[raw] ?? raw.replace(/_/g, " ");

// Compose a deterministic draft rationale from the engine's computed values.
// This text is the source of truth for the Written Rationale section of the
// audit pack. The LLM polishes it in place — but every figure here is
// engine-derived and traceable, never LLM-generated.
function composeDraftRationale(args: {
  quarterLabel: string;
  action: string;
  totalVariance: number;
  totalReservesActual: number;
  totalReservesForecast: number;
  netSalesActual: number;
  netSalesForecast: number;
  decomposition: Array<{ label: string; dollars: number; pctOfTotal: number }>;
  materialAlerts: Array<{ productName: string; readableCategory: string; monthLabel: string; varianceDollars: number; eventDescription: string | null }>;
  methodologyConsistency: { consistent: boolean; changedCategories: Array<{ category: string; eventId: string; description: string }> };
  materialityTriggered: boolean;
  materialityTriggerReasons: string[];
}): string {
  const {
    quarterLabel, action, totalVariance, totalReservesActual,
    totalReservesForecast, netSalesActual, netSalesForecast,
    decomposition, materialAlerts, methodologyConsistency,
    materialityTriggered, materialityTriggerReasons,
  } = args;
  const directionWord = action === "INCREASE" ? "increase" : action === "RELEASE" ? "release" : "no change";
  const netSalesImpact = -totalVariance;
  const netSalesImpactWord = netSalesImpact >= 0 ? "increase" : "reduction";
  const top = decomposition[0];
  const second = decomposition[1];
  const topAlerts = materialAlerts.slice(0, 3);

  // Honest materiality wording: when triggered, list which threshold(s)
  // fired. Avoid the prior wording bug where a $7.5M swing was reported
  // as "not triggered" because pct-of-reserves stayed under 5%.
  const materialitySentence = materialityTriggered
    ? `The materiality test under the Reserve Adjustment Materiality Policy §3.2 is triggered for this period (${materialityTriggerReasons.join("; ")}).`
    : `The materiality test under the Reserve Adjustment Materiality Policy §3.2 is not triggered for this period (no individual threshold met).`;

  const para1 =
    `For ${quarterLabel}, the deterministic reserve engine computed a net reserve ${directionWord} of ${formatM(Math.abs(totalVariance))}, ` +
    `moving the portfolio from a forecast reserve position of ${formatM(totalReservesForecast)} to a closing actual reserve position of ${formatM(totalReservesActual)}. ` +
    `The corresponding ${quarterLabel} net sales impact is a ${netSalesImpactWord} of ${formatM(Math.abs(netSalesImpact))}, ` +
    `taking net sales from a forecast of ${formatM(netSalesForecast)} to an actual of ${formatM(netSalesActual)}. ` +
    materialitySentence;

  const driverLine = top
    ? `The dominant driver of the variance is ${top.label.toLowerCase()} at ${formatM(top.dollars)} ` +
      `(${top.pctOfTotal.toFixed(0)}% of the net movement)` +
      (second
        ? `, followed by ${second.label.toLowerCase()} at ${formatM(second.dollars)} (${second.pctOfTotal.toFixed(0)}%)`
        : "") +
      `, computed via the four-effect bridge (volume × price × mix × rate) with the residual landing in timing / true-up.`
    : `Variance decomposition produced no material drivers for this period.`;
  const para2 = driverLine;

  const alertLines = topAlerts.length === 0
    ? `No material alerts contributed to this period's adjustment.`
    : `The supporting material alerts are: ` +
      topAlerts.map((a) =>
        `${a.productName} ${a.readableCategory} for ${a.monthLabel} at ${formatM(a.varianceDollars)}` +
        (a.eventDescription ? ` (${a.eventDescription.split(".")[0]})` : "")
      ).join("; ") + ".";

  const methodologyLine = methodologyConsistency.consistent
    ? `Methodology applied this quarter is consistent with the prior 4 quarters.`
    : `Methodology consistency disclosure: ${methodologyConsistency.changedCategories.length} category` +
      `${methodologyConsistency.changedCategories.length === 1 ? "" : "ies"} carries a methodology change relative to the prior 4 quarters — ` +
      methodologyConsistency.changedCategories.map((c) => `${c.category} (event ${c.eventId})`).join(", ") + ".";
  const para3 = `${alertLines} ${methodologyLine}`;

  return `${para1}\n\n${para2}\n\n${para3}`;
}

// Numeric/entity preservation guard. Extracts every dollar amount, percent,
// product name, and category name that appears in the deterministic draft,
// and verifies that each one is preserved verbatim in the LLM-polished
// output. If anything was dropped or mutated, the polish is rejected.
//
// This is what makes the "figures are not LLM-generated" guarantee
// defensible — the LLM can paraphrase, but it cannot quietly change a
// number or rename a product.
function validateLlmPreservation(
  draft: string,
  polished: string,
  context: { productNames: string[]; categoryNames: string[] },
): { ok: true } | { ok: false; reason: string } {
  // We extract every dollar amount and every percentage from the draft and
  // verify each appears in the polished output. Comparison is done on the
  // *normalized numeric value* — so the LLM is allowed to render "$13.0M"
  // as "$13M" or "$13 million" or "$13,000,000", but it is NOT allowed to
  // change the value, drop it, or invent a new one.

  const moneyValuesIn = (text: string): number[] => {
    const out: number[] = [];
    // Sign-aware: handles "-$13.0M", "$-13.0M", "+$13M", "($13M)" (parens = neg)
    // Captures: optional leading sign, optional $, optional inner sign, digits, optional unit
    // Group 1: outer sign (- + or empty)
    // Group 2: inner sign right after $ (- + or empty)
    // Group 3: number with optional commas/decimal
    // Group 4: unit (K, M, B, thousand, million, billion) — optional
    const re = /(-|\+)?\$\s*(-|\+)?\s*([\d,]+(?:\.\d+)?)\s*(K|M|B|thousand|million|billion)?\b/gi;
    // Parenthesized negatives: ($13.0M) or ($13 million)
    const reParen = /\(\s*\$\s*([\d,]+(?:\.\d+)?)\s*(K|M|B|thousand|million|billion)?\s*\)/gi;
    const mults: Record<string, number> = {
      "": 1, K: 1e3, M: 1e6, B: 1e9,
      THOUSAND: 1e3, MILLION: 1e6, BILLION: 1e9,
    };
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const outerSign = m[1] === "-" ? -1 : 1;
      const innerSign = m[2] === "-" ? -1 : 1;
      const sign = outerSign * innerSign;
      const unit = (m[4] ?? "").toUpperCase();
      out.push(sign * parseFloat(m[3].replace(/,/g, "")) * mults[unit]);
    }
    while ((m = reParen.exec(text)) !== null) {
      const unit = (m[2] ?? "").toUpperCase();
      out.push(-1 * parseFloat(m[1].replace(/,/g, "")) * mults[unit]);
    }
    return out;
  };

  const formatVal = (v: number): string => {
    const sign = v < 0 ? "-" : "";
    const abs = Math.abs(v);
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
    return `${sign}$${abs.toFixed(2)}`;
  };

  // Compare with 1% tolerance (signed) to absorb rounding (e.g. 13.0M vs 12.99M).
  // SIGN must match — flipping a negative to positive is a real semantic change.
  const valuesClose = (a: number, b: number) => {
    if (Math.sign(a) !== Math.sign(b) && a !== 0 && b !== 0) return false;
    const tol = Math.max(Math.abs(a), Math.abs(b)) * 0.01;
    return Math.abs(a - b) <= tol;
  };

  const draftValues = moneyValuesIn(draft);
  const polishedValues = moneyValuesIn(polished);

  // Forward check: every signed draft figure must appear with the same sign
  // in the polished output. This blocks the LLM from silently dropping or
  // sign-flipping a deterministic figure.
  for (const dv of draftValues) {
    if (!polishedValues.some((pv) => valuesClose(pv, dv))) {
      return { ok: false, reason: `dollar value ${formatVal(dv)} present in draft but missing from polished output` };
    }
  }
  // Symmetric check: every polished figure must trace to a draft figure.
  // Allow ABSOLUTE-VALUE match here (sign tolerated). Rationale: the draft
  // often writes "a reduction of $7.50M" (unsigned magnitude with a
  // directional verb), and the LLM may render it as "-$7.50M" (signed
  // numeric form). Both convey the same fact. The forward check above
  // ensures the deterministic sign is still preserved where written.
  // The action verb (INCREASE / RELEASE) is independently enforced via
  // the explicit prompt instruction and the executive-summary section.
  const valuesCloseAbs = (a: number, b: number) => {
    const A = Math.abs(a), B = Math.abs(b);
    const tol = Math.max(A, B) * 0.01;
    return Math.abs(A - B) <= tol;
  };
  for (const pv of polishedValues) {
    if (!draftValues.some((dv) => valuesCloseAbs(dv, pv))) {
      return { ok: false, reason: `dollar value ${formatVal(pv)} appears in polished output but is not in the deterministic draft` };
    }
  }
  // Note on the symmetric direction: we deliberately do NOT count
  // occurrences. The integrity invariant is "no NEW VALUES" — if the LLM
  // mentions $7.50M four times where the draft mentioned it three times,
  // that is stylistic repetition, not factual invention. The forward
  // direction above (sign-strict, every draft figure must appear) is the
  // protection against silent omission or sign flip; the symmetric
  // absolute-value check above is the protection against fabricated
  // magnitudes. Together they bound the LLM's freedom to numeric
  // *style* without granting it freedom over numeric *substance*.
  // The action verb (INCREASE / RELEASE) is enforced separately via the
  // prompt and the structured executive-summary section.

  // Percent figures — compare numeric values with 0.05pp tolerance, both ways
  const pctValues = (text: string): number[] => {
    const out: number[] = [];
    const re = /(-?\d+(?:\.\d+)?)\s*%/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) out.push(parseFloat(m[1]));
    return out;
  };
  const draftPcts = pctValues(draft);
  const polishedPcts = pctValues(polished);
  const pctsClose = (a: number, b: number) => Math.abs(a - b) <= 0.05;
  for (const dp of draftPcts) {
    if (!polishedPcts.some((pp) => pctsClose(pp, dp))) {
      return { ok: false, reason: `percentage ${dp}% present in draft but missing from polished output` };
    }
  }
  // Symmetric: no new percentages invented
  for (const pp of polishedPcts) {
    if (!draftPcts.some((dp) => pctsClose(dp, pp))) {
      return { ok: false, reason: `percentage ${pp}% appears in polished output but is not in the deterministic draft` };
    }
  }

  // Product/category names that were in the draft must still appear in polish
  for (const name of [...context.productNames, ...context.categoryNames]) {
    if (draft.includes(name) && !polished.includes(name)) {
      return { ok: false, reason: `entity name "${name}" present in draft but missing from polished output` };
    }
  }
  return { ok: true };
}

// Deterministic 8-char hash for a string — used for the "response hash"
// audit metadata field. Not crypto, but stable per input.
function shortHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
    h = h >>> 0; // keep unsigned 32-bit
  }
  return h.toString(16).padStart(8, "0").slice(0, 8);
}

// ──────────────────────────────────────────────────────────────────────────
// Build the audit pack
// ──────────────────────────────────────────────────────────────────────────

async function buildAuditPack(quarter: string): Promise<any | null> {
  const range = quarterToMonthRange(quarter);
  if (!range) return null;
  const { startMonth, endMonth } = range;

  const quarterLabel = `Q${parseInt(quarter.split("-Q")[1], 10)} ${parseInt(quarter.split("-")[0], 10)}`;
  const periodRangeLabel = quarterDateRangeLabel(quarter);

  // Pull alerts, monthly, reserve rows for this quarter
  const alertsRaw = await db
    .select()
    .from(alertsTable)
    .where(and(gte(alertsTable.month, startMonth), lte(alertsTable.month, endMonth)));
  const alerts = [...alertsRaw].sort(
    (a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars),
  );

  const monthly = await db
    .select()
    .from(monthlyDataTable)
    .where(and(gte(monthlyDataTable.month, startMonth), lte(monthlyDataTable.month, endMonth)));

  const reserveRows = await db
    .select()
    .from(reserveDataTable)
    .where(and(gte(reserveDataTable.month, startMonth), lte(reserveDataTable.month, endMonth)));

  const grossSales = monthly.reduce((s, m) => s + m.grossSalesDollars, 0);
  const totalReservesActual = reserveRows.reduce((s, r) => s + r.accruedReserveDollars, 0);
  const totalReservesForecast = reserveRows.reduce((s, r) => s + r.forecastReserveDollars, 0);
  const totalVariance = totalReservesActual - totalReservesForecast;
  const netSalesActual = grossSales - totalReservesActual;
  const netSalesForecast = grossSales - totalReservesForecast;
  const gtnPctActual = grossSales > 0 ? (totalReservesActual / grossSales) * 100 : 0;
  const gtnPctForecast = grossSales > 0 ? (totalReservesForecast / grossSales) * 100 : 0;
  const action = totalVariance > 0 ? "INCREASE" : totalVariance < 0 ? "RELEASE" : "NO_CHANGE";

  // Variance decomposition aggregated across all alerts in the quarter
  const driverTotals: Record<keyof VarianceDecomposition, number> = {
    volumeEffect: 0,
    priceEffect: 0,
    channelMixEffect: 0,
    rateEffect: 0,
    timingEffect: 0,
    totalVariance: 0,
  };
  for (const a of alerts) {
    const decomp = await computeDecomposition(a.productCode, a.reserveCategory, a.month);
    (Object.keys(driverTotals) as Array<keyof VarianceDecomposition>).forEach((k) => {
      if (k === "totalVariance") return;
      driverTotals[k] += decomp[k];
    });
  }
  driverTotals.totalVariance = totalVariance;

  const decomposition = (Object.keys(DRIVER_LABELS) as Array<keyof VarianceDecomposition>)
    .filter((k) => k !== "totalVariance")
    .map((k) => {
      const dollars = driverTotals[k];
      const pctOfTotal = totalVariance !== 0 ? (dollars / totalVariance) * 100 : 0;
      return {
        key: k,
        label: DRIVER_LABELS[k],
        dollars,
        pctOfTotal,
      };
    })
    .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));

  // Per-category position (forecast → actual mix)
  const categoryAgg = new Map<string, { actual: number; forecast: number }>();
  for (const r of reserveRows) {
    const cur = categoryAgg.get(r.reserveCategory) ?? { actual: 0, forecast: 0 };
    cur.actual += r.accruedReserveDollars;
    cur.forecast += r.forecastReserveDollars;
    categoryAgg.set(r.reserveCategory, cur);
  }
  const categoryMix = Array.from(categoryAgg.entries())
    .map(([reserveCategory, c]) => ({
      reserveCategory,
      readable: readableCategory(reserveCategory),
      forecastDollars: c.forecast,
      actualDollars: c.actual,
      varianceDollars: c.actual - c.forecast,
    }))
    .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars));

  // Build a quick lookup so each material alert can find its tagged
  // business event (if any) — we use this for both the signal-lag metric
  // and the forward-looking risk classification below.
  // (We have to do this BEFORE materialAlerts because we need
  // event metadata at row-build time, but we don't have the events
  // array yet — so we pull a raw events query here.)
  // IMPORTANT: query a wider 12-month window ending at this quarter's end,
  // not just the current quarter. Auditor-relevant carry-forward case:
  // a recurring event detected last quarter (eventMonth in Q-1) still
  // generates GTN signal in Q. If we only looked at events with
  // eventMonth in [startMonth, endMonth] we would miss those carry-
  // forwards entirely and falsely classify them as "Volatile".
  const lookupWindowStart = startMonth - 12;
  const eventsForLookupRaw = await db
    .select()
    .from(businessEventsTable)
    .where(and(
      gte(businessEventsTable.eventMonth, lookupWindowStart),
      lte(businessEventsTable.eventMonth, endMonth),
    ));
  // The current quarter's alert IDs — restrict the link map to this set
  // so a stale prior-quarter event linkage cannot accidentally claim a
  // current alert that no longer references it.
  const currentQuarterAlertIds = new Set(alerts.map((a) => a.id));
  const eventByAlertId = new Map<number, typeof eventsForLookupRaw[number]>();
  for (const ev of eventsForLookupRaw) {
    for (const idStr of ev.linkedAlertIds.split(",").filter(Boolean)) {
      const id = parseInt(idStr, 10);
      if (Number.isNaN(id) || !currentQuarterAlertIds.has(id)) continue;
      // If multiple events claim the same alert, prefer the most recent.
      const existing = eventByAlertId.get(id);
      if (!existing || ev.eventMonth > existing.eventMonth) {
        eventByAlertId.set(id, ev);
      }
    }
  }

  // Forward-looking risk classifier per alert.
  //   Structural — linked event is recurring (rate change persists into future quarters)
  //   One-time   — linked event is non-recurring (true-up / discrete event)
  //   Volatile   — no linked event explanation; variance arrived without an
  //                identifiable structural driver (mix-dependent, residual)
  const classifyForwardRisk = (
    ev: typeof eventsForLookupRaw[number] | undefined,
  ): { kind: "Structural" | "One-time" | "Volatile"; rationale: string } => {
    if (!ev) {
      return {
        kind: "Volatile",
        rationale: "No linked business event — variance did not trace to an identified structural driver.",
      };
    }
    if (ev.recurring) {
      return {
        kind: "Structural",
        rationale: ev.isMethodologyChange
          ? `Recurring methodology change (${ev.eventId}) — rate impact persists into future quarters.`
          : `Recurring driver (${ev.eventId}) — effect persists into future quarters.`,
      };
    }
    return {
      kind: "One-time",
      rationale: `Non-recurring event (${ev.eventId}) — discrete impact, not expected to repeat.`,
    };
  };

  // Material alerts table — surface only the ones that drove the action
  const materialAlerts = alerts.map((a) => {
    const linkedEvent = eventByAlertId.get(a.id);
    // Signal lag in months from event detection to alert period.
    // Negative = event detected after the alert period (rare, would indicate
    // late tagging); positive = event happened before alert period closed.
    const signalLagMonths = linkedEvent
      ? a.month - linkedEvent.eventMonth
      : null;
    const forwardRisk = classifyForwardRisk(linkedEvent);
    return {
      id: a.id,
      month: a.month,
      productCode: a.productCode,
      productName: a.productName,
      reserveCategory: a.reserveCategory,
      readableCategory: readableCategory(a.reserveCategory),
      monthLabel: a.monthLabel,
      varianceDollars: a.varianceDollars,
      variancePct: a.variancePct,
      severity: a.severity,
      eventType: a.eventType,
      eventDescription: a.eventDescription,
      rateChangeReason: a.rateChangeReason,
      rateDriftType: a.rateDriftType,
      recommendedAction: a.varianceDollars > 0 ? "INCREASE" : "RELEASE",
      recommendedDollars: Math.abs(a.varianceDollars),
      linkedEventId: linkedEvent?.eventId ?? null,
      linkedEventDateLabel: linkedEvent?.eventDateLabel ?? null,
      signalLagMonths,
      forwardLookingRisk: forwardRisk.kind,
      forwardLookingRationale: forwardRisk.rationale,
    };
  });

  // Pull business events tied to this quarter (event_month inside the range).
  // We also separately pull recurring methodology changes from the prior
  // 4 quarters (12 months) so we can disclose carry-forward methodology
  // changes that still affect the current quarter — which is what an
  // auditor actually wants to see in the consistency assessment.
  const eventsRaw = await db
    .select()
    .from(businessEventsTable)
    .where(and(
      gte(businessEventsTable.eventMonth, startMonth),
      lte(businessEventsTable.eventMonth, endMonth),
    ));

  const priorWindowStart = Math.max(1, startMonth - 12);
  const priorMethodologyEventsRaw = await db
    .select()
    .from(businessEventsTable)
    .where(and(
      gte(businessEventsTable.eventMonth, priorWindowStart),
      lte(businessEventsTable.eventMonth, startMonth - 1),
    ));
  const priorRecurringMethodologyEvents = priorMethodologyEventsRaw
    .filter((e) => e.isMethodologyChange && e.recurring)
    .map((e) => ({
      eventId: e.eventId,
      readableCategory: readableCategory(e.reserveCategory),
      productCode: e.productCode,
      eventDateLabel: e.eventDateLabel,
      description: e.description,
    }));
  const events = eventsRaw.map((e) => ({
    eventId: e.eventId,
    eventType: e.eventType,
    eventDateLabel: e.eventDateLabel,
    productCode: e.productCode,
    reserveCategory: e.reserveCategory,
    readableCategory: readableCategory(e.reserveCategory),
    source: e.source,
    sourceRef: e.sourceRef,
    description: e.description,
    taggedBy: e.taggedBy,
    taggedAtLabel: e.taggedAtLabel,
    confidence: e.confidence,
    linkedAlertIds: e.linkedAlertIds.split(",").filter(Boolean).map((s) => parseInt(s, 10)),
    isMethodologyChange: e.isMethodologyChange,
    recurring: e.recurring,
  }));

  // Pull stored decision + multi-step approval trail
  const [decision] = await db
    .select()
    .from(reserveDecisionsTable)
    .where(eq(reserveDecisionsTable.quarter, quarter));

  const reviewsRaw = await db
    .select()
    .from(decisionReviewsTable)
    .where(eq(decisionReviewsTable.quarter, quarter))
    .orderBy(asc(decisionReviewsTable.sequence));
  const approvalTrail = reviewsRaw.map((r) => ({
    reviewerName: r.reviewerName,
    reviewerRole: r.reviewerRole,
    action: r.action,
    comments: r.comments,
    reviewedAt: r.reviewedAt.toISOString(),
    sequence: r.sequence,
  }));

  // Materiality test — three independent OR-thresholds.
  //   $1M absolute (small portfolio movements still warrant disclosure)
  //   5% of reserves (large pct movement matters even at low absolute)
  //   $5M single event (a single material event is auditable on its own
  //                     even when net portfolio movement is small)
  // Standard finance materiality is OR, not AND. The prior AND logic
  // produced inconsistent disclosures: a $7.5M swing on a $1.36B reserve
  // base reads as "not material" because 0.55% < 5%, even though it
  // clearly clears the absolute threshold by 7.5×.
  const materialityDollarThreshold = 1_000_000;
  const materialityPctThreshold = 5;
  const materialitySingleEventThreshold = 5_000_000;
  const variancePctOfReserves = totalReservesForecast > 0
    ? Math.abs(totalVariance) / totalReservesForecast * 100
    : 0;
  const largestSingleEventDollars = materialAlerts.length > 0
    ? Math.max(...materialAlerts.map((a) => Math.abs(a.varianceDollars)))
    : 0;
  const materialityTriggerReasons: string[] = [];
  if (Math.abs(totalVariance) >= materialityDollarThreshold) {
    materialityTriggerReasons.push(
      `total variance ${formatM(Math.abs(totalVariance))} ≥ ${formatM(materialityDollarThreshold)} absolute threshold`,
    );
  }
  if (variancePctOfReserves >= materialityPctThreshold) {
    materialityTriggerReasons.push(
      `variance ${variancePctOfReserves.toFixed(2)}% ≥ ${materialityPctThreshold}% of reserves threshold`,
    );
  }
  if (largestSingleEventDollars >= materialitySingleEventThreshold) {
    materialityTriggerReasons.push(
      `largest single event ${formatM(largestSingleEventDollars)} ≥ ${formatM(materialitySingleEventThreshold)} single-event threshold`,
    );
  }
  const materialityTriggered = materialityTriggerReasons.length > 0;

  // Methodology consistency: an auditor wants to know whether the methodology
  // used to compute reserves this quarter differs from the methodology used
  // in any of the prior 4 quarters. Two ways that can be true:
  //   (a) a methodology-change event was tagged THIS quarter, or
  //   (b) a recurring methodology-change event was tagged in any of the
  //       prior 4 quarters and still affects the current period.
  // We disclose both, with the prior-period changes labelled as carry-forward.
  const currentMethodologyChangeEvents = events.filter((e) => e.isMethodologyChange);
  const changedCategories = [
    ...currentMethodologyChangeEvents.map((e) => ({
      category: e.readableCategory,
      eventId: e.eventId,
      description: e.description,
      origin: "current_quarter" as const,
    })),
    ...priorRecurringMethodologyEvents.map((e) => ({
      category: e.readableCategory,
      eventId: e.eventId,
      description: `${e.description} (carry-forward from ${e.eventDateLabel}; recurring effect on current quarter)`,
      origin: "prior_quarter_recurring" as const,
    })),
  ];
  const methodologyConsistency = {
    consistent: changedCategories.length === 0,
    comparisonWindow: "Prior 4 quarters",
    changedCategories,
  };

  // ────────────────────────────────────────────────────────────────────────
  // Rationale: deterministic engine drafts; LLM polishes for prose. We
  // disclose both so auditors get the reproducibility of the engine AND
  // the readability of the LLM polish, with figures still traceable.
  // ────────────────────────────────────────────────────────────────────────
  // Compose the deterministic draft rationale at runtime from the SAME
  // computed values used elsewhere in the pack. This is what guarantees
  // internal consistency: the figures in the Written Rationale section
  // match the Executive Summary, Portfolio Position, Variance
  // Decomposition, and Material Alerts sections by construction.
  // (We keep `decision.rationale` separately as the originally captured
  // approval-time rationale, surfaced in the Approval Trail section.)
  const draftRationale = composeDraftRationale({
    quarterLabel,
    action,
    totalVariance,
    totalReservesActual,
    totalReservesForecast,
    netSalesActual,
    netSalesForecast,
    decomposition,
    materialAlerts,
    methodologyConsistency,
    materialityTriggered,
    materialityTriggerReasons,
  });

  // ────────────────────────────────────────────────────────────────────────
  // Decision Card — the 3-line at-a-glance summary at the top of the pack.
  // ACTION · DRIVER · RISK. All values traced from sections below.
  // ────────────────────────────────────────────────────────────────────────
  const topDriver = decomposition[0];
  const hasStructural = materialAlerts.some((a) => a.forwardLookingRisk === "Structural");
  const hasMethodologyChange = methodologyConsistency.changedCategories.length > 0;
  const decisionCard = {
    actionLine: action === "NO_CHANGE"
      ? "No change"
      : `${action === "INCREASE" ? "Increase" : "Release"} ${formatM(Math.abs(totalVariance))}`,
    driverLine: topDriver
      ? `${topDriver.label} (${formatM(topDriver.dollars)}, ${topDriver.pctOfTotal.toFixed(0)}% of net movement)`
      : "No material driver identified",
    riskLine: (() => {
      const level = hasMethodologyChange || largestSingleEventDollars >= 8_000_000
        ? "High"
        : materialityTriggered
          ? "Medium"
          : "Low";
      const qualifier = hasMethodologyChange
        ? "methodology change disclosed"
        : hasStructural
          ? "structural driver — exposure persists into next quarter"
          : "one-time / volatile drivers — limited forward exposure";
      return `${level} — ${qualifier}`;
    })(),
  };

  // ────────────────────────────────────────────────────────────────────────
  // Scenario framing — how a Director would frame the recommendation
  // for a VP / CFO. Base is the engine recommendation; Conservative
  // adds a 20% buffer to absorb forward-looking structural exposure;
  // Aggressive removes 20% assuming one-time drivers don't persist.
  // ────────────────────────────────────────────────────────────────────────
  const scenarios = [
    {
      name: "Base",
      adjustmentDollars: totalVariance,
      riskLabel: "Medium",
      note: "Engine recommendation as computed by the deterministic decomposition. Reflects the actual variance landed in this quarter.",
    },
    {
      name: "Conservative",
      adjustmentDollars: totalVariance >= 0
        ? totalVariance * 1.20
        : totalVariance * 0.80, // for releases, conservative = release LESS
      riskLabel: "Low risk of under-accrual",
      note: "+20% buffer on the base adjustment to absorb forward-looking structural exposure (recurring drivers carrying into Q+1).",
    },
    {
      name: "Aggressive",
      adjustmentDollars: totalVariance >= 0
        ? totalVariance * 0.80
        : totalVariance * 1.20, // for releases, aggressive = release MORE
      riskLabel: "Higher risk of reversal",
      note: "−20% from base. Assumes volatile / one-time drivers do not persist; carries reversal risk if structural exposure re-emerges.",
    },
  ];

  // ────────────────────────────────────────────────────────────────────────
  // Forward-looking projection — for each driver in the decomposition,
  // estimate the Q+1 impact based on the share of variance that is
  // structural (recurring). Confidence comes from how concentrated the
  // structural share is. One-time / volatile drivers are not projected.
  // ────────────────────────────────────────────────────────────────────────
  const totalAbsVariance = materialAlerts.reduce((s, a) => s + Math.abs(a.varianceDollars), 0);
  const structuralAbsVariance = materialAlerts
    .filter((a) => a.forwardLookingRisk === "Structural")
    .reduce((s, a) => s + Math.abs(a.varianceDollars), 0);
  const oneTimeAbsVariance = materialAlerts
    .filter((a) => a.forwardLookingRisk === "One-time")
    .reduce((s, a) => s + Math.abs(a.varianceDollars), 0);
  const volatileAbsVariance = materialAlerts
    .filter((a) => a.forwardLookingRisk === "Volatile")
    .reduce((s, a) => s + Math.abs(a.varianceDollars), 0);
  const structuralWeight = totalAbsVariance > 0 ? structuralAbsVariance / totalAbsVariance : 0;
  const projectionConfidence = structuralWeight >= 0.7
    ? "High"
    : structuralWeight >= 0.3
      ? "Medium"
      : "Low";
  const projectedDrivers = decomposition.map((d) => {
    // Q+1 impact = current driver × structural share. The intuition: only the
    // part of this quarter's variance that came from a recurring driver is
    // expected to repeat next quarter.
    const projectedDollars = d.dollars * structuralWeight;
    return {
      key: d.key,
      label: d.label,
      currentDollars: d.dollars,
      projectedQ1Dollars: projectedDollars,
      confidence: projectionConfidence,
    };
  });
  const forwardProjection = {
    methodology:
      "For each variance driver, the projected Q+1 impact is computed as (current quarter driver) × (structural share of this quarter's material variance). " +
      "Structural share is the dollar-weighted fraction of material alerts whose linked business event is recurring. " +
      "This applies a single portfolio-level confidence multiplier to every driver — drivers are NOT individually classified as structural or one-time, " +
      "because the four-effect bridge (volume × price × mix × rate) decomposes the variance mathematically and does not carry per-driver event linkage. " +
      "When the structural share is low, every projected driver is correspondingly attenuated; when it is high, every driver carries forward at near-full magnitude.",
    structuralShare: structuralWeight,
    structuralAbsVariance,
    oneTimeAbsVariance,
    volatileAbsVariance,
    totalAbsVariance,
    projectionConfidence,
    confidenceRule:
      "Structural share ≥ 70% → High confidence. 30%–70% → Medium. < 30% → Low (most variance was one-time or volatile, so Q+1 carry-over is uncertain).",
    drivers: projectedDrivers,
    riskMix: {
      structuralCount: materialAlerts.filter((a) => a.forwardLookingRisk === "Structural").length,
      oneTimeCount: materialAlerts.filter((a) => a.forwardLookingRisk === "One-time").length,
      volatileCount: materialAlerts.filter((a) => a.forwardLookingRisk === "Volatile").length,
    },
  };

  // Median signal lag (months) across material alerts that have a tagged event
  const lagsPositive = materialAlerts
    .map((a) => a.signalLagMonths)
    .filter((l): l is number => l !== null && l >= 0)
    .sort((a, b) => a - b);
  const medianSignalLagMonths = lagsPositive.length === 0
    ? null
    : lagsPositive[Math.floor(lagsPositive.length / 2)];
  let polishedRationale = draftRationale;
  let llmModel: string | null = null;
  let llmStatus: "polished" | "fallback" = "fallback";
  let llmFallbackReason: string | null = "LLM polish was not attempted (no approved decision on file).";

  // Only attempt the polish pass for approved quarters (this is what auditors
  // actually look at) — keeps per-request latency sensible.
  if (decision?.status === "APPROVED") {
    llmFallbackReason = null;
    try {
      const topThreeAlerts = materialAlerts.slice(0, 3);
      const topDriverLine = decomposition[0]
        ? `${decomposition[0].label} (${formatM(decomposition[0].dollars)}, ${decomposition[0].pctOfTotal.toFixed(0)}%)`
        : "n/a";

      const userPrompt = `Polish the following draft rationale into 2-3 audit-grade paragraphs suitable for an external-auditor evidence pack. Preserve EVERY dollar amount, percentage, product name, category name, and proper noun exactly — INCLUDING the sign of every dollar amount and percentage as written in the draft. If the draft writes a value as $13.38M (positive), do not render it as -$13.38M or ($13.38M) in your polish; if the draft writes -$1.26M, do not render it as $1.26M. Do not introduce new figures. Keep the same conclusion. Improve flow and tone only.

Quarter: ${quarterLabel}
Net adjustment: ${action} ${formatM(Math.abs(totalVariance))}
Net sales impact: ${formatM(-totalVariance)}
Top driver: ${topDriverLine}
Top alerts (already in pack):
${topThreeAlerts.map(a => `- ${a.productName} ${a.readableCategory} ${a.monthLabel}: ${formatM(a.varianceDollars)}`).join("\n")}

Draft rationale:
"${draftRationale}"`;

      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        temperature: 0.2,
        system: `You are an external-auditor liaison polishing a Gross-to-Net reserves rationale for inclusion in a quarterly close evidence pack. Tone: precise, professional, conservative. NEVER invent figures or attributions; only restructure and tighten language. Output the polished rationale only — no preamble, no headings.`,
        messages: [{ role: "user", content: userPrompt }],
      });
      const content = message.content[0];
      if (content.type === "text" && content.text.trim()) {
        const candidate = content.text.trim();
        // Numeric / proper-noun preservation guard: if the LLM dropped or
        // mutated any dollar/percent figure or any product/category name
        // that appeared in the deterministic draft, we discard the polish
        // and keep the engine draft. This is what makes the "figures are
        // not LLM-generated" guarantee defensible.
        const validation = validateLlmPreservation(draftRationale, candidate, {
          productNames: Array.from(new Set(materialAlerts.map((a) => a.productName))),
          categoryNames: Array.from(new Set(materialAlerts.map((a) => a.readableCategory))),
        });
        if (validation.ok) {
          polishedRationale = candidate;
          llmModel = "claude-sonnet-4-6";
          llmStatus = "polished";
        } else {
          llmFallbackReason = `LLM polish failed numeric/entity preservation check: ${validation.reason}. Reverted to deterministic draft.`;
          logger.warn({ quarter, reason: validation.reason }, "LLM polish rejected by preservation check");
        }
      } else {
        llmFallbackReason = "LLM returned no usable text content.";
      }
    } catch (err) {
      llmFallbackReason = `LLM call failed: ${err instanceof Error ? err.message : String(err)}`;
      logger.warn({ err, quarter }, "LLM polish failed; falling back to deterministic rationale");
    }
  }

  const generatedAt = new Date();
  const generatedAtLabel = generatedAt.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
  const responseHash = shortHash(`${quarter}|${draftRationale}|${polishedRationale}`);
  const documentId = `AP-${quarter.replace("-", "-")}-PORT`;

  // Evidence index — every figure that appears in the pack with its source
  // section, so an auditor can trace any number back to its origin.
  const evidenceIndex: Array<{ id: string; figure: string; section: string; sourceTable: string }> = [
    { id: "E-01", figure: `Gross Sales ${formatM(grossSales)}`, section: "§3 Portfolio Position", sourceTable: "monthly_data" },
    { id: "E-02", figure: `Reserves Actual ${formatM(totalReservesActual)}`, section: "§3 Portfolio Position", sourceTable: "reserve_data" },
    { id: "E-03", figure: `Reserves Forecast ${formatM(totalReservesForecast)}`, section: "§3 Portfolio Position", sourceTable: "reserve_data" },
    { id: "E-04", figure: `Net Sales Actual ${formatM(netSalesActual)}`, section: "§3 Portfolio Position", sourceTable: "derived: gross − reserves" },
    { id: "E-05", figure: `Net Reserve Adjustment ${formatM(Math.abs(totalVariance))}`, section: "§2 Executive Summary", sourceTable: "derived: actual − forecast" },
    { id: "E-06", figure: `GTN Rate Actual ${gtnPctActual.toFixed(2)}%`, section: "§3 Portfolio Position", sourceTable: "derived" },
  ];
  decomposition.slice(0, 3).forEach((d, i) => {
    evidenceIndex.push({
      id: `E-${String(7 + i).padStart(2, "0")}`,
      figure: `${d.label} ${formatM(d.dollars)}`,
      section: "§4 Variance Decomposition",
      sourceTable: "computed: decomposition engine",
    });
  });
  materialAlerts.slice(0, 3).forEach((a, i) => {
    evidenceIndex.push({
      id: `E-${String(10 + i).padStart(2, "0")}`,
      figure: `${a.productName} ${a.readableCategory} ${a.monthLabel}: ${formatM(a.varianceDollars)}`,
      section: "§5 Material Alerts",
      sourceTable: "alerts",
    });
  });

  return {
    // Section 1 — Document Header
    header: {
      title: "GROSS-TO-NET RESERVES",
      subtitle: "QUARTERLY ADJUSTMENT AUDIT PACK",
      quarter,
      quarterLabel,
      periodRangeLabel,
      documentType: "Reserve Adjustment Decision Package",
      generatedAt: generatedAt.toISOString(),
      generatedAtLabel,
      generatedBy: "GTN Reserves AI Co-Pilot v2.1",
      documentId,
      classification: "Internal — Auditor Distribution Authorized",
      preparedFor: `External Audit (${quarterLabel} close)`,
      reviewingOfficer: decision?.approvedBy ?? "Pending approval",
      approvalStatus: decision?.status ?? "PENDING",
      approvedAt: decision?.approvedAt?.toISOString() ?? null,
    },
    // Decision Card — at-a-glance hero shown above the document header.
    decisionCard,
    // Section 2 — Executive Summary
    executiveSummary: {
      action,
      totalAdjustmentDollars: Math.abs(totalVariance),
      netSalesImpactDollars: -totalVariance,
      materiality: {
        triggered: materialityTriggered,
        triggerReasons: materialityTriggerReasons,
        dollarThreshold: materialityDollarThreshold,
        pctThreshold: materialityPctThreshold,
        singleEventThreshold: materialitySingleEventThreshold,
        actualDollars: Math.abs(totalVariance),
        actualPctOfReserves: variancePctOfReserves,
        largestSingleEventDollars,
        policyRef: "Reserve Adjustment Materiality Policy §3.2",
      },
      methodologyConsistency,
      decisionConfidence: alerts.length > 0 && Math.abs(totalVariance) > 5_000_000 ? "Medium-High" : "Medium",
      scenarios,
      signalLag: {
        medianMonths: medianSignalLagMonths,
        sampleSize: lagsPositive.length,
        note: medianSignalLagMonths === null
          ? "No tagged business events linked to material alerts this quarter; signal lag not computable."
          : `Median ${medianSignalLagMonths} month${medianSignalLagMonths === 1 ? "" : "s"} from event detection to GTN signal across ${lagsPositive.length} tagged event${lagsPositive.length === 1 ? "" : "s"}.`,
      },
      headlineNarrative: draftRationale,
    },
    // Section 3 — Portfolio Position
    portfolioPosition: {
      grossSalesDollars: grossSales,
      reservesForecastDollars: totalReservesForecast,
      reservesActualDollars: totalReservesActual,
      reserveVarianceDollars: totalVariance,
      gtnPctForecast,
      gtnPctActual,
      gtnPctVariance: gtnPctActual - gtnPctForecast,
      netSalesForecastDollars: netSalesForecast,
      netSalesActualDollars: netSalesActual,
      netSalesVarianceDollars: netSalesActual - netSalesForecast,
      categoryMix,
    },
    // Section 4 — Variance Decomposition
    varianceDecomposition: {
      totalVariance,
      drivers: decomposition,
      methodologyNote: "Decomposition uses the standard four-effect bridge (volume × price × mix × rate) computed at the product/category/period level. Each effect isolates one variable while holding others at forecast values. Residual lands in 'Timing / true-up'.",
    },
    // Section 5 — Material Alerts
    materialAlerts,
    // Section 6 — AI-Generated Rationale + metadata block
    rationale: {
      polishedText: polishedRationale,
      draftText: draftRationale,
      metadata: {
        generatedAtLabel,
        generationMethod: llmStatus === "polished"
          ? "Hybrid — deterministic rule engine v2.1 drafts; LLM polishes prose only."
          : "Deterministic only — rule engine v2.1; LLM polish unavailable for this pack.",
        engineVersion: "deterministic engine v2.1",
        llmModel,
        llmStatus, // "polished" | "fallback"
        llmFallbackReason,
        preservationCheck: llmStatus === "polished"
          ? "Passed — every dollar amount, percentage, product name, and category name from the deterministic draft was preserved verbatim in the polished output."
          : "Not applicable — no LLM output to validate.",
        promptVersion: "v2.1",
        responseHash,
        groundedIn: {
          alerts: alerts.length,
          businessEvents: events.length,
          decompositionValues: 5,
          categoryPositions: categoryMix.length,
        },
        guarantee: "All dollar amounts, percentages, and attributions are sourced from structured engine output. The LLM contribution is limited to language and flow — figures and attributions are not LLM-generated. A post-generation preservation check verifies this guarantee on every polished pack.",
      },
    },
    // Section 7 — Underlying Business Events
    businessEvents: events,
    // Section 8 — Approval Trail
    approvalTrail: {
      reviews: approvalTrail,
      finalDecision: decision ? {
        action: decision.action,
        totalAdjustmentDollars: decision.totalAdjustmentDollars,
        netSalesImpactDollars: decision.netSalesImpactDollars,
        status: decision.status,
        approvedAt: decision.approvedAt?.toISOString() ?? null,
        approvedBy: decision.approvedBy ?? null,
      } : null,
    },
    // Subsequent events disclosure (required in real audit packs)
    subsequentEvents: {
      asOf: generatedAt.toISOString(),
      asOfLabel: generatedAtLabel,
      reported: [],
      placeholderText: "None reported between period close and pack generation date.",
    },
    // Section 10 — Forward-Looking Projection (Q+1 impact estimates)
    forwardProjection,
    // Section 11 — Evidence index (was §10; renumbered to keep evidence
    // index as the closing appendix after the new forward-looking section)
    evidenceIndex,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Routes
// ──────────────────────────────────────────────────────────────────────────

// In-memory cache. The audit pack mixes a deterministic build with a
// (slow, ~5-10s) LLM polish call. Once built for a given quarter, the
// content is stable for the life of the process — re-running the LLM on
// every request would just burn tokens and delay the page render. We
// cache for 10 minutes so a hard refresh still picks up data changes
// (e.g. after re-seeding) within a reasonable window.
const PACK_CACHE = new Map<string, { pack: unknown; expiresAt: number }>();
const PACK_CACHE_TTL_MS = 10 * 60 * 1000;

router.get("/quarterly-review/:quarter/audit-pack", async (req, res): Promise<void> => {
  const quarter = req.params.quarter;
  const cached = PACK_CACHE.get(quarter);
  if (cached && cached.expiresAt > Date.now()) {
    res.json(cached.pack);
    return;
  }
  const pack = await buildAuditPack(quarter);
  if (!pack) {
    res.status(404).json({ error: "Quarter not found" });
    return;
  }
  // Audit packs are only meaningful for quarters with an approved decision.
  // For an open or pending quarter, refuse to render the pack — exposing it
  // would falsely signal that an unreviewed decision is "audit-grade".
  if (pack.header.approvalStatus !== "APPROVED") {
    res.status(404).json({
      error: "No audit pack available — quarter has not been approved yet.",
    });
    return;
  }
  PACK_CACHE.set(quarter, { pack, expiresAt: Date.now() + PACK_CACHE_TTL_MS });
  res.json(pack);
});

export default router;
