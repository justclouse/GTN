import {
  type DataSnapshot,
  type FindingSeverity,
  type RateCell,
  RULES,
  driftSeverity,
  dollarSeverity,
  monthToQuarter,
  categoryLabel,
  formatDollars,
} from "./shared";

// ──────────────────────────────────────────────────────────────────────────
// Reserve Sentinel — rules engine. Five checks run on demand against the live
// snapshot. Every finding's evidence text is derived from the same numbers used
// to fire the rule, so card and detail can never disagree.
// ──────────────────────────────────────────────────────────────────────────

export type FindingType =
  | "SUSTAINED_RATE_DRIFT"
  | "MATERIAL_SHOCK"
  | "QUARTER_CLOSE_RISK"
  | "OFFSET_RISK"
  | "FORECAST_STALENESS";

export interface SentinelEvidenceRow {
  month: number;
  monthLabel: string;
  actualRatePct: number;
  forecastRatePct: number;
  driftBps: number;
  varianceDollars: number;
}

export interface SentinelFinding {
  id: string;
  type: FindingType;
  typeLabel: string;
  severity: FindingSeverity;
  productCode: string | null;
  productName: string | null;
  reserveCategory: string | null;
  reserveCategoryLabel: string | null;
  quarter: string;
  title: string;
  detail: string;
  metricLabel: string;
  metricValue: string;
  evidence: SentinelEvidenceRow[];
  alertIds: number[];
  recommendedAction: string;
}

const TYPE_LABELS: Record<FindingType, string> = {
  SUSTAINED_RATE_DRIFT: "Sustained Rate Drift",
  MATERIAL_SHOCK: "Material Shock",
  QUARTER_CLOSE_RISK: "Quarter Close Risk",
  OFFSET_RISK: "Offset Risk",
  FORECAST_STALENESS: "Forecast Staleness",
};

function evidenceRow(c: RateCell): SentinelEvidenceRow {
  return {
    month: c.month,
    monthLabel: c.monthLabel,
    actualRatePct: c.actualRatePct,
    forecastRatePct: c.forecastRatePct,
    driftBps: c.driftBps,
    varianceDollars: c.varianceDollars,
  };
}

/** Find the alert id (if any) for a given product/category/month. */
function alertIdFor(snap: DataSnapshot, alertIndex: Map<string, number>, c: RateCell): number | null {
  return alertIndex.get(`${c.productCode}|${c.reserveCategory}|${c.month}`) ?? null;
}

/**
 * Check 1 — Sustained Rate Drift.
 * A run of ≥2 consecutive months where |drift| ≥ 150bps in the same direction.
 * Severity by the run's peak |drift|.
 */
function checkSustainedDrift(snap: DataSnapshot, alertIndex: Map<string, number>): SentinelFinding[] {
  const out: SentinelFinding[] = [];
  for (const [key, cells] of snap.byKey) {
    // Walk consecutive months building same-direction runs above the floor.
    let run: RateCell[] = [];
    const flush = () => {
      if (run.length >= RULES.SUSTAINED_DRIFT_MONTHS) {
        const peak = run.reduce((m, c) => (Math.abs(c.driftBps) > Math.abs(m.driftBps) ? c : m), run[0]);
        const last = run[run.length - 1];
        const dir = peak.driftBps > 0 ? "+" : "";
        const [productCode, reserveCategory] = key.split("|");
        const alertIds = run.map((c) => alertIdFor(snap, alertIndex, c)).filter((x): x is number => x != null);
        out.push({
          id: `SUSTAINED_RATE_DRIFT:${key}:${last.month}`,
          type: "SUSTAINED_RATE_DRIFT",
          typeLabel: TYPE_LABELS.SUSTAINED_RATE_DRIFT,
          severity: driftSeverity(Math.abs(peak.driftBps)),
          productCode,
          productName: peak.productName,
          reserveCategory,
          reserveCategoryLabel: categoryLabel(reserveCategory),
          quarter: monthToQuarter(last.month).quarter,
          title: `${peak.productName} ${categoryLabel(reserveCategory)} — sustained rate drift ${dir}${peak.driftBps.toFixed(0)}bps`,
          detail: `Actual reserve rate has run ${dir}${peak.driftBps.toFixed(0)}bps above forecast for ${run.length} consecutive months (${run[0].monthLabel}–${last.monthLabel}), peaking at ${last.actualRatePct.toFixed(1)}% vs a ${last.forecastRatePct.toFixed(1)}% forecast. The forecast assumption is not tracking the realized rate.`,
          metricLabel: "Peak drift",
          metricValue: `${dir}${peak.driftBps.toFixed(0)}bps`,
          evidence: run.map(evidenceRow),
          alertIds,
          recommendedAction: `Rebaseline the ${categoryLabel(reserveCategory)} rate toward the realized level (~${last.actualRatePct.toFixed(1)}%) — see Rate Adjustment Agent.`,
        });
      }
      run = [];
    };
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const over = Math.abs(c.driftBps) >= RULES.SUSTAINED_DRIFT_BPS;
      const sameDir = run.length === 0 || Math.sign(c.driftBps) === Math.sign(run[run.length - 1].driftBps);
      const consecutive = run.length === 0 || c.month === run[run.length - 1].month + 1;
      if (over && sameDir && consecutive) {
        run.push(c);
      } else {
        flush();
        if (over) run = [c];
      }
    }
    flush();
  }
  return out.sort((a, b) => Math.abs(parseFloat(b.metricValue)) - Math.abs(parseFloat(a.metricValue)));
}

/**
 * Check 2 — Material Shock.
 * Single-month variance > $5M AND > 5% of forecast.
 */
function checkMaterialShock(snap: DataSnapshot, alertIndex: Map<string, number>): SentinelFinding[] {
  const out: SentinelFinding[] = [];
  for (const c of snap.cells) {
    if (Math.abs(c.varianceDollars) > RULES.MATERIAL_SHOCK_DOLLARS && Math.abs(c.variancePct) > RULES.MATERIAL_SHOCK_PCT) {
      const alertId = alertIdFor(snap, alertIndex, c);
      const dir = c.varianceDollars > 0 ? "over-accrual" : "release";
      out.push({
        id: `MATERIAL_SHOCK:${c.productCode}|${c.reserveCategory}:${c.month}`,
        type: "MATERIAL_SHOCK",
        typeLabel: TYPE_LABELS.MATERIAL_SHOCK,
        severity: dollarSeverity(Math.abs(c.varianceDollars)),
        productCode: c.productCode,
        productName: c.productName,
        reserveCategory: c.reserveCategory,
        reserveCategoryLabel: categoryLabel(c.reserveCategory),
        quarter: c.quarter,
        title: `${c.productName} ${categoryLabel(c.reserveCategory)} — ${formatDollars(c.varianceDollars)} ${dir} in ${c.monthLabel}`,
        detail: `${c.monthLabel} reserve actual diverged from forecast by ${formatDollars(c.varianceDollars)} (${c.variancePct.toFixed(1)}%), exceeding the $5M / 5% single-month shock threshold.`,
        metricLabel: "Variance",
        metricValue: formatDollars(c.varianceDollars),
        evidence: [evidenceRow(c)],
        alertIds: alertId != null ? [alertId] : [],
        recommendedAction: `Confirm the driver via the Variance Attribution Agent before quarter close.`,
      });
    }
  }
  return out.sort((a, b) => Math.abs(b.evidence[0].varianceDollars) - Math.abs(a.evidence[0].varianceDollars));
}

/**
 * Check 3 — Quarter Close Risk (portfolio, current quarter).
 * Fires if total open material variance > $10M OR any critical single-month shock exists.
 */
function checkQuarterCloseRisk(snap: DataSnapshot, currentQuarter: string): SentinelFinding[] {
  const qCells = snap.cells.filter((c) => c.quarter === currentQuarter);
  const material = qCells.filter(
    (c) => Math.abs(c.varianceDollars) > RULES.MATERIAL_SHOCK_DOLLARS && Math.abs(c.variancePct) > RULES.MATERIAL_SHOCK_PCT,
  );
  const totalAbs = material.reduce((s, c) => s + Math.abs(c.varianceDollars), 0);
  const netVariance = material.reduce((s, c) => s + c.varianceDollars, 0);
  const hasCritical = material.some((c) => Math.abs(c.varianceDollars) >= 10_000_000);
  if (totalAbs <= RULES.QUARTER_CLOSE_DOLLARS && !hasCritical) return [];
  const { quarterLabel } = monthToQuarter(snap.latestMonth);
  return [
    {
      id: `QUARTER_CLOSE_RISK:${currentQuarter}`,
      type: "QUARTER_CLOSE_RISK",
      typeLabel: TYPE_LABELS.QUARTER_CLOSE_RISK,
      severity: hasCritical ? "critical" : "high",
      productCode: null,
      productName: null,
      reserveCategory: null,
      reserveCategoryLabel: null,
      quarter: currentQuarter,
      title: `${quarterLabel} — ${formatDollars(totalAbs)} of unresolved material variance heading into close`,
      detail: `${material.length} material variances totalling ${formatDollars(totalAbs)} gross (${formatDollars(netVariance)} net) remain unresolved in ${quarterLabel}. ${hasCritical ? "At least one is a critical single-event shock (≥$10M). " : ""}These should be dispositioned before the quarterly reserve decision is locked.`,
      metricLabel: "Open material variance",
      metricValue: formatDollars(totalAbs),
      evidence: material
        .slice()
        .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars))
        .map(evidenceRow),
      alertIds: [],
      recommendedAction: `Run the Quarterly Review to net these into a single portfolio decision.`,
    },
  ];
}

/**
 * Check 4 — Offset Risk (portfolio, current quarter).
 * Large opposing swings (each ≥$5M) that partially mask each other so the net
 * looks calmer than the underlying gross movement.
 */
function checkOffsetRisk(snap: DataSnapshot, currentQuarter: string): SentinelFinding[] {
  const qCells = snap.cells.filter(
    (c) => c.quarter === currentQuarter && Math.abs(c.varianceDollars) >= 1_000_000,
  );
  const posSum = qCells.filter((c) => c.varianceDollars > 0).reduce((s, c) => s + c.varianceDollars, 0);
  const negSum = Math.abs(qCells.filter((c) => c.varianceDollars < 0).reduce((s, c) => s + c.varianceDollars, 0));
  if (posSum < RULES.OFFSET_SWING_DOLLARS || negSum < RULES.OFFSET_SWING_DOLLARS) return [];
  const smaller = Math.min(posSum, negSum);
  const larger = Math.max(posSum, negSum);
  if (smaller / larger < RULES.OFFSET_MASK_RATIO) return [];
  const net = posSum - negSum;
  const { quarterLabel } = monthToQuarter(snap.latestMonth);
  return [
    {
      id: `OFFSET_RISK:${currentQuarter}`,
      type: "OFFSET_RISK",
      typeLabel: TYPE_LABELS.OFFSET_RISK,
      severity: "high",
      productCode: null,
      productName: null,
      reserveCategory: null,
      reserveCategoryLabel: null,
      quarter: currentQuarter,
      title: `${quarterLabel} — opposing swings of ${formatDollars(posSum)} and ${formatDollars(-negSum)} mask a ${formatDollars(net)} net`,
      detail: `${quarterLabel} has ${formatDollars(posSum)} of accruals offset by ${formatDollars(-negSum)} of releases, netting to only ${formatDollars(net)}. The calm net hides two material movements that should each be reviewed on their own merits.`,
      metricLabel: "Gross opposing swing",
      metricValue: formatDollars(posSum + negSum),
      evidence: qCells
        .slice()
        .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars))
        .slice(0, 8)
        .map(evidenceRow),
      alertIds: [],
      recommendedAction: `Disaggregate the net — review the accrual and release legs separately in the Quarterly Review.`,
    },
  ];
}

/**
 * Check 5 — Forecast Staleness.
 * Latest-month |drift| ≥ 100bps AND the trailing-3-month average actual rate
 * sits ≥100bps away from the latest forecast rate — i.e. the forecast has not
 * caught up to where actuals have already settled.
 */
function checkForecastStaleness(snap: DataSnapshot, alertIndex: Map<string, number>): SentinelFinding[] {
  const out: SentinelFinding[] = [];
  for (const [key, cells] of snap.byKey) {
    if (cells.length < 3) continue;
    const latest = cells[cells.length - 1];
    if (Math.abs(latest.driftBps) < RULES.STALENESS_DRIFT_BPS) continue;
    const trailing = cells.slice(-3);
    const avgActual = trailing.reduce((s, c) => s + c.actualRatePct, 0) / trailing.length;
    const gapBps = (avgActual - latest.forecastRatePct) * 100;
    if (Math.abs(gapBps) < RULES.STALENESS_DRIFT_BPS) continue;
    const [productCode, reserveCategory] = key.split("|");
    const dir = gapBps > 0 ? "+" : "";
    const alertIds = trailing.map((c) => alertIdFor(snap, alertIndex, c)).filter((x): x is number => x != null);
    out.push({
      id: `FORECAST_STALENESS:${key}:${latest.month}`,
      type: "FORECAST_STALENESS",
      typeLabel: TYPE_LABELS.FORECAST_STALENESS,
      severity: driftSeverity(Math.abs(gapBps)),
      productCode,
      productName: latest.productName,
      reserveCategory,
      reserveCategoryLabel: categoryLabel(reserveCategory),
      quarter: monthToQuarter(latest.month).quarter,
      title: `${latest.productName} ${categoryLabel(reserveCategory)} — forecast ${dir}${gapBps.toFixed(0)}bps behind settled actuals`,
      detail: `Actuals have settled near ${avgActual.toFixed(1)}% over the last 3 months, but the latest forecast still assumes ${latest.forecastRatePct.toFixed(1)}% — a ${dir}${gapBps.toFixed(0)}bps gap. The forecast has not been rebaselined to the established run-rate.`,
      metricLabel: "Forecast gap",
      metricValue: `${dir}${gapBps.toFixed(0)}bps`,
      evidence: trailing.map(evidenceRow),
      alertIds,
      recommendedAction: `Update the forward forecast to ~${avgActual.toFixed(1)}% to stop carrying the same miss each month.`,
    });
  }
  return out.sort((a, b) => Math.abs(parseFloat(b.metricValue)) - Math.abs(parseFloat(a.metricValue)));
}

export interface SentinelResult {
  findings: SentinelFinding[];
  lastRun: string;
  checksRun: number;
  bySeverity: { critical: number; high: number; medium: number };
}

/** Build a fast lookup of alert ids by product|category|month. */
export async function buildAlertIndex(snap: DataSnapshot): Promise<Map<string, number>> {
  const { db } = await import("@workspace/db");
  const { alertsTable } = await import("@workspace/db");
  const alerts = await db.select().from(alertsTable);
  const idx = new Map<string, number>();
  for (const a of alerts) idx.set(`${a.productCode}|${a.reserveCategory}|${a.month}`, a.id);
  return idx;
}

export function runSentinel(snap: DataSnapshot, alertIndex: Map<string, number>): SentinelResult {
  const currentQuarter = monthToQuarter(snap.latestMonth).quarter;
  const findings: SentinelFinding[] = [
    ...checkSustainedDrift(snap, alertIndex),
    ...checkMaterialShock(snap, alertIndex),
    ...checkQuarterCloseRisk(snap, currentQuarter),
    ...checkOffsetRisk(snap, currentQuarter),
    ...checkForecastStaleness(snap, alertIndex),
  ];
  const order: Record<FindingSeverity, number> = { critical: 0, high: 1, medium: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    findings,
    lastRun: new Date().toISOString(),
    checksRun: 5,
    bySeverity: {
      critical: findings.filter((f) => f.severity === "critical").length,
      high: findings.filter((f) => f.severity === "high").length,
      medium: findings.filter((f) => f.severity === "medium").length,
    },
  };
}
