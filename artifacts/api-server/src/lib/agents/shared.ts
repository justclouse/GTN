import { db } from "@workspace/db";
import {
  reserveDataTable,
  monthlyDataTable,
  productsTable,
  alertsTable,
  businessEventsTable,
} from "@workspace/db";
import type { BusinessEvent } from "@workspace/db";
import { logger } from "../logger";

// ──────────────────────────────────────────────────────────────────────────
// Reserve Intelligence Agents — shared engine primitives.
//
// Every agent computes from the same in-memory snapshot of the data tables so a
// real data pipeline drops in cleanly: nothing here is hardcoded to the demo.
// ──────────────────────────────────────────────────────────────────────────

// Thresholds (single source of truth for all agent rules)
export const RULES = {
  SUSTAINED_DRIFT_BPS: 150, // Sentinel: sustained rate drift floor
  SUSTAINED_DRIFT_MONTHS: 2, // consecutive months required
  MATERIAL_SHOCK_DOLLARS: 5_000_000,
  MATERIAL_SHOCK_PCT: 5,
  QUARTER_CLOSE_DOLLARS: 10_000_000,
  OFFSET_SWING_DOLLARS: 5_000_000,
  OFFSET_MASK_RATIO: 0.3, // smaller opposing side ≥30% of larger ⇒ they mask each other
  STALENESS_DRIFT_BPS: 100,
  // Assumption Registry status bands (absolute bps drift)
  ASSUMPTION_WATCH_BPS: 75,
  ASSUMPTION_ACTION_BPS: 150,
} as const;

export type FindingSeverity = "medium" | "high" | "critical";

/** Shared confidence band used by multiple agents. */
export type Confidence = "High" | "Medium" | "Low";

/** Drift-based severity (bps): 150–249 medium, 250–399 high, 400+ critical. */
export function driftSeverity(absBps: number): FindingSeverity {
  if (absBps >= 400) return "critical";
  if (absBps >= 250) return "high";
  return "medium";
}

/** Dollar-based severity: ≥$10M critical, ≥$5M high, else medium. */
export function dollarSeverity(absDollars: number): FindingSeverity {
  if (absDollars >= 10_000_000) return "critical";
  if (absDollars >= 5_000_000) return "high";
  return "medium";
}

// ── Time helpers (Month 1 = Jan 2024) ──────────────────────────────────────
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function monthIndexToLabel(month: number): string {
  const yearOffset = Math.floor((month - 1) / 12);
  const year = 2024 + yearOffset;
  const monthInYear = (month - 1) % 12;
  return `${MONTH_NAMES[monthInYear]} ${year}`;
}

export function monthToQuarter(month: number): { quarter: string; quarterLabel: string } {
  const yearOffset = Math.floor((month - 1) / 12);
  const year = 2024 + yearOffset;
  const monthInYear = ((month - 1) % 12) + 1;
  const q = Math.ceil(monthInYear / 3);
  return { quarter: `${year}-Q${q}`, quarterLabel: `Q${q} ${year}` };
}

export function quarterToMonthRange(quarter: string): { startMonth: number; endMonth: number } | null {
  const match = quarter.match(/^(\d{4})-Q([1-4])$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const q = parseInt(match[2], 10);
  const yearOffset = year - 2024;
  if (yearOffset < 0) return null;
  const startMonth = yearOffset * 12 + (q - 1) * 3 + 1;
  return { startMonth, endMonth: startMonth + 2 };
}

export function formatDollars(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function categoryLabel(category: string): string {
  return category.replace(/_/g, " ");
}

// ── Snapshot: one row per (product, category, month) with rates + drift ─────
export interface RateCell {
  productCode: string;
  productName: string;
  reserveCategory: string;
  month: number;
  monthLabel: string;
  quarter: string;
  grossSalesDollars: number;
  accruedReserveDollars: number;
  forecastReserveDollars: number;
  varianceDollars: number;
  variancePct: number;
  actualRatePct: number;
  forecastRatePct: number;
  driftBps: number; // actualRate - forecastRate, in basis points (signed)
}

export interface DataSnapshot {
  cells: RateCell[];
  latestMonth: number;
  productNames: Map<string, string>;
  // (productCode|reserveCategory) → cells sorted by month asc
  byKey: Map<string, RateCell[]>;
  events: BusinessEvent[];
}

/** Load and index the full data snapshot. */
export async function loadSnapshot(): Promise<DataSnapshot> {
  const [reserveRows, monthlyRows, products, events] = await Promise.all([
    db.select().from(reserveDataTable),
    db.select().from(monthlyDataTable),
    db.select().from(productsTable),
    db.select().from(businessEventsTable),
  ]);

  const productNames = new Map<string, string>();
  products.forEach((p) => productNames.set(p.code, p.name));

  const grossByKey = new Map<string, number>();
  for (const m of monthlyRows) grossByKey.set(`${m.productCode}|${m.month}`, m.grossSalesDollars);

  const latestMonth = monthlyRows.reduce((mx, m) => Math.max(mx, m.month), 1);

  // Data-integrity guard: agents derive every reserve rate from
  // accrued/forecast dollars ÷ gross sales (joined monthly_data ↔ reserve_data by
  // productCode+month). A reserve_data row with no matching gross would silently
  // yield a 0% rate and suppress all findings — so surface the gap loudly instead
  // of failing quietly when a real source-data pipeline is dropped in.
  const missingGross = reserveRows.filter(
    (r) => !((grossByKey.get(`${r.productCode}|${r.month}`) ?? 0) > 0),
  );
  if (missingGross.length > 0) {
    const sample = missingGross
      .slice(0, 10)
      .map((r) => `${r.productCode}|m${r.month}`)
      .join(", ");
    logger.warn(
      {
        missingGrossCount: missingGross.length,
        reserveRowCount: reserveRows.length,
        sample,
      },
      "Reserve Intelligence: reserve_data rows have no matching monthly_data gross sales (productCode+month). Their rates resolve to 0% and agents will not flag them. Ensure monthly_data has a row for every (productCode, month) present in reserve_data.",
    );
  }

  const cells: RateCell[] = reserveRows.map((r) => {
    const gross = grossByKey.get(`${r.productCode}|${r.month}`) ?? 0;
    const actualRatePct = gross > 0 ? (r.accruedReserveDollars / gross) * 100 : 0;
    const forecastRatePct = gross > 0 ? (r.forecastReserveDollars / gross) * 100 : 0;
    const driftBps = (actualRatePct - forecastRatePct) * 100;
    return {
      productCode: r.productCode,
      productName: productNames.get(r.productCode) ?? r.productCode,
      reserveCategory: r.reserveCategory,
      month: r.month,
      monthLabel: monthIndexToLabel(r.month),
      quarter: monthToQuarter(r.month).quarter,
      grossSalesDollars: gross,
      accruedReserveDollars: r.accruedReserveDollars,
      forecastReserveDollars: r.forecastReserveDollars,
      varianceDollars: r.varianceDollars,
      variancePct: r.variancePct,
      actualRatePct,
      forecastRatePct,
      driftBps,
    };
  });

  const byKey = new Map<string, RateCell[]>();
  for (const c of cells) {
    const k = `${c.productCode}|${c.reserveCategory}`;
    const arr = byKey.get(k) ?? [];
    arr.push(c);
    byKey.set(k, arr);
  }
  for (const arr of byKey.values()) arr.sort((a, b) => a.month - b.month);

  return { cells, latestMonth, productNames, byKey, events };
}

/** Find the most relevant business event for a (product, category) within a trailing window. */
export function findLinkedEvent(
  snap: DataSnapshot,
  productCode: string,
  reserveCategory: string,
  endMonth: number,
  windowMonths = 12,
): BusinessEvent | null {
  const startMonth = endMonth - windowMonths + 1;
  const matches = snap.events
    .filter(
      (e) =>
        e.productCode === productCode &&
        e.reserveCategory === reserveCategory &&
        e.eventMonth >= startMonth &&
        e.eventMonth <= endMonth,
    )
    .sort((a, b) => b.eventMonth - a.eventMonth);
  return matches[0] ?? null;
}

export { alertsTable };
