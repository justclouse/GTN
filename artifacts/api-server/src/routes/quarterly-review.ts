import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  reserveDataTable,
  monthlyDataTable,
  reserveDecisionsTable,
} from "@workspace/db";
import { sql, eq, and, gte, lte, desc } from "drizzle-orm";
import { computeDecomposition, type VarianceDecomposition } from "../lib/decomposition";

const router: IRouter = Router();

// Month 1 = Jan 2024 (matches existing seed convention)
function monthToQuarter(month: number): { quarter: string; label: string; quarterStart: number; quarterEnd: number } {
  const monthZero = month - 1;
  const yearOffset = Math.floor(monthZero / 12);
  const monthInYear = monthZero % 12;
  const year = 2024 + yearOffset;
  const qIndex = Math.floor(monthInYear / 3);
  const qNum = qIndex + 1;
  const quarter = `${year}-Q${qNum}`;
  const label = `Q${qNum} ${year}`;
  const quarterStart = yearOffset * 12 + qIndex * 3 + 1;
  const quarterEnd = quarterStart + 2;
  return { quarter, label, quarterStart, quarterEnd };
}

function parseQuarter(q: string): { quarterStart: number; quarterEnd: number; label: string; quarter: string } | null {
  const match = q.match(/^(\d{4})-Q([1-4])$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const qNum = parseInt(match[2], 10);
  const yearOffset = year - 2024;
  if (yearOffset < 0) return null;
  const quarterStart = yearOffset * 12 + (qNum - 1) * 3 + 1;
  const quarterEnd = quarterStart + 2;
  return {
    quarterStart,
    quarterEnd,
    label: `Q${qNum} ${year}`,
    quarter: q,
  };
}

function formatDollarsSimple(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

const DRIVER_LABELS: Record<keyof Omit<VarianceDecomposition, "totalVariance">, string> = {
  volumeEffect: "Volume change (units)",
  priceEffect: "Price change (WAC)",
  channelMixEffect: "Channel mix shift",
  rateEffect: "Reserve rate change",
  timingEffect: "Timing of payments",
};

// GET /api/quarterly-review/quarters → list of quarters with data
router.get("/quarterly-review/quarters", async (_req, res) => {
  const monthsRows = await db
    .selectDistinct({ month: monthlyDataTable.month })
    .from(monthlyDataTable)
    .orderBy(monthlyDataTable.month);

  const quarterMap = new Map<string, { quarter: string; label: string; latestMonth: number }>();
  for (const { month } of monthsRows) {
    const q = monthToQuarter(month);
    const existing = quarterMap.get(q.quarter);
    if (!existing || month > existing.latestMonth) {
      quarterMap.set(q.quarter, { quarter: q.quarter, label: q.label, latestMonth: month });
    }
  }

  const quarters = Array.from(quarterMap.values()).sort((a, b) =>
    a.quarter < b.quarter ? -1 : a.quarter > b.quarter ? 1 : 0
  );

  // Find current quarter (latest with data)
  const currentQuarter = quarters[quarters.length - 1]?.quarter ?? null;

  res.json({ quarters: quarters.map(({ quarter, label }) => ({ quarter, label })), currentQuarter });
});

// GET /api/quarterly-review?quarter=YYYY-Q[1-4]
router.get("/quarterly-review", async (req, res): Promise<void> => {
  const quarterParam = String(req.query.quarter || "");
  let parsed = parseQuarter(quarterParam);

  // If no quarter specified, default to latest with data
  if (!parsed) {
    const latestRow = await db
      .select({ month: sql<number>`max(${monthlyDataTable.month})` })
      .from(monthlyDataTable);
    const latestMonth = latestRow[0]?.month ?? 0;
    if (!latestMonth) {
      res.status(404).json({ error: "No data" });
      return;
    }
    const q = monthToQuarter(latestMonth);
    parsed = { quarter: q.quarter, label: q.label, quarterStart: q.quarterStart, quarterEnd: q.quarterEnd };
  }

  const { quarterStart, quarterEnd, quarter, label } = parsed;

  // Pull all monthly data for the quarter
  const monthlyRows = await db
    .select()
    .from(monthlyDataTable)
    .where(and(gte(monthlyDataTable.month, quarterStart), lte(monthlyDataTable.month, quarterEnd)));

  const reserveRows = await db
    .select()
    .from(reserveDataTable)
    .where(and(gte(reserveDataTable.month, quarterStart), lte(reserveDataTable.month, quarterEnd)));

  const alertRows = await db
    .select()
    .from(alertsTable)
    .where(and(gte(alertsTable.month, quarterStart), lte(alertsTable.month, quarterEnd)))
    .orderBy(desc(alertsTable.varianceDollars));

  // Portfolio totals
  const totalGrossSales = monthlyRows.reduce((s, r) => s + r.grossSalesDollars, 0);
  const totalReservesActual = monthlyRows.reduce((s, r) => s + r.totalReserveDollars, 0);
  const totalNetSalesActual = totalGrossSales - totalReservesActual;
  const gtnPctActual = totalGrossSales > 0 ? (totalReservesActual / totalGrossSales) * 100 : 0;

  // Forecast totals: derived from reserve_data forecasts
  const totalReservesForecast = reserveRows.reduce((s, r) => s + r.forecastReserveDollars, 0);
  const totalReservesActualByCat = reserveRows.reduce((s, r) => s + r.accruedReserveDollars, 0);
  // Note: monthlyRows.totalReserveDollars should ~= totalReservesActualByCat. Use the canonical sum.

  const totalNetSalesForecast = totalGrossSales - totalReservesForecast;
  const gtnPctForecast = totalGrossSales > 0 ? (totalReservesForecast / totalGrossSales) * 100 : 0;

  const portfolioVarianceDollars = totalReservesActual - totalReservesForecast;
  const portfolioVariancePct = totalReservesForecast > 0 ? (portfolioVarianceDollars / totalReservesForecast) * 100 : 0;

  // Net action
  const netAction =
    Math.abs(portfolioVarianceDollars) < 250_000
      ? "NO_CHANGE"
      : portfolioVarianceDollars > 0
        ? "INCREASE"
        : "RELEASE";
  const netActionDollars = Math.abs(portfolioVarianceDollars);
  const netSalesImpact = -portfolioVarianceDollars;

  // Compute decomposition for every (product, category, month) in the quarter and aggregate
  const aggregateDrivers: Record<keyof Omit<VarianceDecomposition, "totalVariance">, number> = {
    volumeEffect: 0,
    priceEffect: 0,
    channelMixEffect: 0,
    rateEffect: 0,
    timingEffect: 0,
  };
  for (const r of reserveRows) {
    if (Math.abs(r.varianceDollars) < 100_000) continue; // skip tiny variances to keep decomposition cost down
    try {
      const d = await computeDecomposition(r.productCode, r.reserveCategory, r.month);
      aggregateDrivers.volumeEffect += d.volumeEffect;
      aggregateDrivers.priceEffect += d.priceEffect;
      aggregateDrivers.channelMixEffect += d.channelMixEffect;
      aggregateDrivers.rateEffect += d.rateEffect;
      aggregateDrivers.timingEffect += d.timingEffect;
    } catch {
      // ignore
    }
  }

  const topDrivers = (
    Object.entries(aggregateDrivers) as Array<[keyof typeof aggregateDrivers, number]>
  )
    .map(([k, v]) => ({ label: DRIVER_LABELS[k], dollars: v }))
    .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars))
    .slice(0, 3);

  // Breakdown by product
  const byProductMap = new Map<
    string,
    { productCode: string; varianceDollars: number; grossSales: number; reservesActual: number; reservesForecast: number }
  >();
  for (const r of reserveRows) {
    const cur = byProductMap.get(r.productCode) || {
      productCode: r.productCode,
      varianceDollars: 0,
      grossSales: 0,
      reservesActual: 0,
      reservesForecast: 0,
    };
    cur.varianceDollars += r.varianceDollars;
    cur.reservesActual += r.accruedReserveDollars;
    cur.reservesForecast += r.forecastReserveDollars;
    byProductMap.set(r.productCode, cur);
  }
  for (const m of monthlyRows) {
    const cur = byProductMap.get(m.productCode);
    if (cur) cur.grossSales += m.grossSalesDollars;
  }
  const byProduct = Array.from(byProductMap.values())
    .map((p) => ({
      productCode: p.productCode,
      grossSales: p.grossSales,
      reservesActual: p.reservesActual,
      reservesForecast: p.reservesForecast,
      varianceDollars: p.varianceDollars,
      variancePct: p.reservesForecast > 0 ? (p.varianceDollars / p.reservesForecast) * 100 : 0,
      action:
        Math.abs(p.varianceDollars) < 250_000
          ? "NO_CHANGE"
          : p.varianceDollars > 0
            ? "INCREASE"
            : "RELEASE",
    }))
    .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars));

  // Breakdown by category
  const byCategoryMap = new Map<
    string,
    { reserveCategory: string; varianceDollars: number; reservesActual: number; reservesForecast: number }
  >();
  for (const r of reserveRows) {
    const cur = byCategoryMap.get(r.reserveCategory) || {
      reserveCategory: r.reserveCategory,
      varianceDollars: 0,
      reservesActual: 0,
      reservesForecast: 0,
    };
    cur.varianceDollars += r.varianceDollars;
    cur.reservesActual += r.accruedReserveDollars;
    cur.reservesForecast += r.forecastReserveDollars;
    byCategoryMap.set(r.reserveCategory, cur);
  }
  const byCategory = Array.from(byCategoryMap.values())
    .map((c) => ({
      reserveCategory: c.reserveCategory,
      reservesActual: c.reservesActual,
      reservesForecast: c.reservesForecast,
      varianceDollars: c.varianceDollars,
      variancePct: c.reservesForecast > 0 ? (c.varianceDollars / c.reservesForecast) * 100 : 0,
      action:
        Math.abs(c.varianceDollars) < 250_000
          ? "NO_CHANGE"
          : c.varianceDollars > 0
            ? "INCREASE"
            : "RELEASE",
    }))
    .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars));

  // Decisions logged for this quarter
  const decisions = await db
    .select()
    .from(reserveDecisionsTable)
    .where(eq(reserveDecisionsTable.quarter, quarter))
    .orderBy(desc(reserveDecisionsTable.amountDollars));

  // Top driver phrase for the rationale
  const top = topDrivers[0];
  const direction = portfolioVarianceDollars > 0 ? "above" : "below";
  const rationale =
    netAction === "NO_CHANGE"
      ? `Portfolio reserves landed within $250K of forecast for ${label}. No portfolio-wide adjustment recommended.`
      : top
        ? `Across the portfolio, accrued reserves came in ${direction} forecast by ${formatDollarsSimple(
            Math.abs(portfolioVarianceDollars)
          )} for ${label}. ${top.label} is the largest single driver (${formatDollarsSimple(
            Math.abs(top.dollars)
          )}). Recommend a net ${
            netAction === "INCREASE" ? "increase" : "release"
          } of ${formatDollarsSimple(netActionDollars)} in reserves, which will move reported net sales by ${
            netSalesImpact > 0 ? "+" : ""
          }${formatDollarsSimple(netSalesImpact)} for the period.`
        : `Net portfolio variance is ${formatDollarsSimple(
            portfolioVarianceDollars
          )} for ${label}. Recommend a net ${
            netAction === "INCREASE" ? "increase" : "release"
          } of ${formatDollarsSimple(netActionDollars)}.`;

  // List of available quarters (for the selector)
  const monthsRows = await db.selectDistinct({ month: monthlyDataTable.month }).from(monthlyDataTable);
  const quarterMap = new Map<string, string>();
  for (const { month } of monthsRows) {
    const q = monthToQuarter(month);
    if (!quarterMap.has(q.quarter)) quarterMap.set(q.quarter, q.label);
  }
  const allQuarters = Array.from(quarterMap.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([quarter, label]) => ({ quarter, label }));

  const isCurrent = quarter === allQuarters[allQuarters.length - 1]?.quarter;

  res.json({
    quarter,
    label,
    isCurrent,
    portfolio: {
      grossSales: totalGrossSales,
      reservesActual: totalReservesActual,
      reservesForecast: totalReservesForecast,
      netSalesActual: totalNetSalesActual,
      netSalesForecast: totalNetSalesForecast,
      gtnPctActual,
      gtnPctForecast,
    },
    netAction: {
      action: netAction,
      varianceDollars: portfolioVarianceDollars,
      adjustmentDollars: netActionDollars,
      netSalesImpact,
      rationale,
    },
    topDrivers,
    byProduct,
    byCategory,
    alerts: alertRows.map((a) => ({
      ...a,
      ageDays: Math.floor((Date.now() - a.detectedAt.getTime()) / 86400000),
      eventType: a.eventType ?? null,
      eventDescription: a.eventDescription ?? null,
    })),
    decisions: decisions.map((d) => ({
      ...d,
      productCode: d.productCode ?? null,
      reserveCategory: d.reserveCategory ?? null,
      decidedAt: d.decidedAt.toISOString(),
    })),
    availableQuarters: allQuarters,
  });
});

export default router;
