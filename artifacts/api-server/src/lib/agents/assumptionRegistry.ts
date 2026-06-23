import {
  type DataSnapshot,
  type RateCell,
  RULES,
  monthToQuarter,
  categoryLabel,
} from "./shared";

// ──────────────────────────────────────────────────────────────────────────
// Assumption Registry — every (product, category) reserve-rate assumption with
// its current drift, status band, and trailing trend. Computed live so a new
// data load re-scores every assumption automatically.
// ──────────────────────────────────────────────────────────────────────────

export type AssumptionStatus = "STABLE" | "WATCH" | "ACTION_NEEDED";

export interface AssumptionTrendPoint {
  month: number;
  monthLabel: string;
  driftBps: number;
  actualRatePct: number;
  forecastRatePct: number;
}

export interface AssumptionRow {
  key: string; // productCode|reserveCategory
  productCode: string;
  productName: string;
  reserveCategory: string;
  reserveCategoryLabel: string;
  currentActualRatePct: number;
  currentForecastRatePct: number;
  driftBps: number;
  status: AssumptionStatus;
  statusReason: string;
  monthsDrifting: number; // consecutive months ≥ WATCH threshold ending at latest
  latestMonth: number;
  latestMonthLabel: string;
  quarter: string;
  trend: AssumptionTrendPoint[];
}

/** Count consecutive trailing months whose |drift| ≥ floor. */
function consecutiveDrifting(cells: RateCell[], floorBps: number): number {
  let n = 0;
  for (let i = cells.length - 1; i >= 0; i--) {
    if (Math.abs(cells[i].driftBps) >= floorBps) n++;
    else break;
  }
  return n;
}

function classifyStatus(latestAbsBps: number, sustainedAtActionFloor: boolean): {
  status: AssumptionStatus;
  reason: string;
} {
  if (latestAbsBps >= RULES.ASSUMPTION_ACTION_BPS && sustainedAtActionFloor) {
    return {
      status: "ACTION_NEEDED",
      reason: `Drift ≥${RULES.ASSUMPTION_ACTION_BPS}bps sustained for ${RULES.SUSTAINED_DRIFT_MONTHS}+ months`,
    };
  }
  if (latestAbsBps >= RULES.ASSUMPTION_WATCH_BPS) {
    return {
      status: "WATCH",
      reason: `Drift ${RULES.ASSUMPTION_WATCH_BPS}–${RULES.ASSUMPTION_ACTION_BPS - 1}bps — monitor`,
    };
  }
  return { status: "STABLE", reason: `Drift < ${RULES.ASSUMPTION_WATCH_BPS}bps — tracking forecast` };
}

export function buildAssumptionRegistry(snap: DataSnapshot): AssumptionRow[] {
  const rows: AssumptionRow[] = [];
  for (const [key, cells] of snap.byKey) {
    if (cells.length === 0) continue;
    const latest = cells[cells.length - 1];
    const [productCode, reserveCategory] = key.split("|");
    const latestAbs = Math.abs(latest.driftBps);
    const actionRun = consecutiveDrifting(cells, RULES.ASSUMPTION_ACTION_BPS);
    const watchRun = consecutiveDrifting(cells, RULES.ASSUMPTION_WATCH_BPS);
    const sustainedAtAction = actionRun >= RULES.SUSTAINED_DRIFT_MONTHS;
    const { status, reason } = classifyStatus(latestAbs, sustainedAtAction);
    const trend: AssumptionTrendPoint[] = cells.slice(-6).map((c) => ({
      month: c.month,
      monthLabel: c.monthLabel,
      driftBps: c.driftBps,
      actualRatePct: c.actualRatePct,
      forecastRatePct: c.forecastRatePct,
    }));
    rows.push({
      key,
      productCode,
      productName: latest.productName,
      reserveCategory,
      reserveCategoryLabel: categoryLabel(reserveCategory),
      currentActualRatePct: latest.actualRatePct,
      currentForecastRatePct: latest.forecastRatePct,
      driftBps: latest.driftBps,
      status,
      statusReason: reason,
      monthsDrifting: status === "STABLE" ? 0 : watchRun,
      latestMonth: latest.month,
      latestMonthLabel: latest.monthLabel,
      quarter: monthToQuarter(latest.month).quarter,
      trend,
    });
  }
  const statusOrder: Record<AssumptionStatus, number> = { ACTION_NEEDED: 0, WATCH: 1, STABLE: 2 };
  return rows.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) return statusOrder[a.status] - statusOrder[b.status];
    return Math.abs(b.driftBps) - Math.abs(a.driftBps);
  });
}

export function getAssumption(snap: DataSnapshot, key: string): AssumptionRow | null {
  return buildAssumptionRegistry(snap).find((r) => r.key === key) ?? null;
}
