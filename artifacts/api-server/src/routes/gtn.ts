import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
  alertsTable,
} from "@workspace/db";
import { eq, and, gte, lte, desc, sql } from "drizzle-orm";
import {
  ListMonthlyDataQueryParams,
  ListReserveDataQueryParams,
  GetPeriodKpisQueryParams,
  GetTrendDataQueryParams,
  ListChannelDataQueryParams,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";

const router: IRouter = Router();

function getMonthLabel(month: number): string {
  const base = new Date(2024, 0, 1);
  base.setMonth(base.getMonth() + month - 1);
  return base.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function formatMillions(val: number): number {
  return Math.round(val * 100) / 100;
}

// GET /gtn/dashboard
router.get("/gtn/dashboard", async (req, res): Promise<void> => {
  req.log.info("Fetching dashboard data");

  // TTM = months 13-24 (last 12 months)
  const ttmData = await db
    .select()
    .from(monthlyDataTable)
    .where(gte(monthlyDataTable.month, 13));

  const prevYearData = await db
    .select()
    .from(monthlyDataTable)
    .where(and(gte(monthlyDataTable.month, 1), lte(monthlyDataTable.month, 12)));

  const totalGrossSalesTTM = ttmData.reduce((s, r) => s + r.grossSalesDollars, 0);
  const totalReservesTTM = ttmData.reduce((s, r) => s + r.totalReserveDollars, 0);
  const netSalesTTM = totalGrossSalesTTM - totalReservesTTM;
  const gtnPctTTM = totalGrossSalesTTM > 0 ? (totalReservesTTM / totalGrossSalesTTM) * 100 : 0;

  const totalGrossYoY = prevYearData.reduce((s, r) => s + r.grossSalesDollars, 0);
  const totalReservesYoY = prevYearData.reduce((s, r) => s + r.totalReserveDollars, 0);
  const netSalesYoY = totalGrossYoY - totalReservesYoY;
  const gtnPctYoY = totalGrossYoY > 0 ? (totalReservesYoY / totalGrossYoY) * 100 : 0;

  // MoM: month 24 vs month 23
  const month24 = ttmData.filter(r => r.month === 24);
  const month23 = await db.select().from(monthlyDataTable).where(eq(monthlyDataTable.month, 23));

  const gross24 = month24.reduce((s, r) => s + r.grossSalesDollars, 0);
  const gross23 = month23.reduce((s, r) => s + r.grossSalesDollars, 0);
  const res24 = month24.reduce((s, r) => s + r.totalReserveDollars, 0);
  const res23 = month23.reduce((s, r) => s + r.totalReserveDollars, 0);

  const kpis = {
    totalGrossSalesTTM,
    totalReservesTTM,
    gtnPctTTM,
    netSalesTTM,
    grossSalesMoMDelta: gross23 > 0 ? ((gross24 - gross23) / gross23) * 100 : 0,
    reservesMoMDelta: res23 > 0 ? ((res24 - res23) / res23) * 100 : 0,
    gtnPctMoMDelta: 0,
    netSalesMoMDelta: 0,
    grossSalesYoYDelta: totalGrossYoY > 0 ? ((totalGrossSalesTTM - totalGrossYoY) / totalGrossYoY) * 100 : 0,
    reservesYoYDelta: totalReservesYoY > 0 ? ((totalReservesTTM - totalReservesYoY) / totalReservesYoY) * 100 : 0,
    gtnPctYoYDelta: gtnPctTTM - gtnPctYoY,
    netSalesYoYDelta: netSalesYoY > 0 ? ((netSalesTTM - netSalesYoY) / netSalesYoY) * 100 : 0,
  };

  // Heatmap: most recent month (24) reserves vs forecast
  const heatmapData = await db
    .select()
    .from(reserveDataTable)
    .where(eq(reserveDataTable.month, 24));

  const products = await db.select().from(productsTable);
  const productMap = Object.fromEntries(products.map(p => [p.code, p.name]));

  const heatmap = heatmapData.map(rd => ({
    productCode: rd.productCode,
    productName: productMap[rd.productCode] ?? rd.productCode,
    reserveCategory: rd.reserveCategory,
    varianceDollars: rd.varianceDollars,
    variancePct: rd.variancePct,
    severity: Math.abs(rd.varianceDollars) >= 10_000_000 ? "critical"
      : Math.abs(rd.varianceDollars) >= 5_000_000 ? "high"
      : Math.abs(rd.varianceDollars) >= 1_000_000 ? "medium"
      : "low",
  }));

  // Top 5 alerts
  const topAlerts = await db
    .select()
    .from(alertsTable)
    .orderBy(desc(sql`abs(${alertsTable.varianceDollars})`))
    .limit(5);

  const topAlertsFormatted = topAlerts.map(a => ({
    ...a,
    ageDays: Math.floor((Date.now() - a.detectedAt.getTime()) / 86400000),
    eventType: a.eventType ?? null,
    eventDescription: a.eventDescription ?? null,
    rateChangeReason: a.rateChangeReason ?? null,
    rateDriftType: a.rateDriftType ?? null,
  }));

  // Trend data (all 24 months, portfolio-level)
  const allReserveData = await db.select().from(reserveDataTable);
  const allMonthlyData = await db.select().from(monthlyDataTable);

  const trendByMonth: Record<number, Record<string, number> & { grossSales: number }> = {};
  for (let m = 1; m <= 24; m++) {
    trendByMonth[m] = {
      grossSales: 0,
      Medicaid_Rebates: 0,
      "340B_Chargebacks": 0,
      Commercial_Rebates: 0,
      Medicare_Part_D: 0,
      Copay_Cards: 0,
      Returns: 0,
      Wholesaler_Fees: 0,
      Prompt_Pay: 0,
    };
  }

  for (const md of allMonthlyData) {
    trendByMonth[md.month].grossSales += md.grossSalesDollars;
  }

  for (const rd of allReserveData) {
    if (trendByMonth[rd.month]) {
      trendByMonth[rd.month][rd.reserveCategory] = (trendByMonth[rd.month][rd.reserveCategory] ?? 0) + rd.accruedReserveDollars;
    }
  }

  const trendData = Object.entries(trendByMonth).map(([monthStr, data]) => {
    const month = parseInt(monthStr);
    const gs = data.grossSales;
    const safe = (v: number) => gs > 0 ? (v / gs) * 100 : 0;
    const total = Object.entries(data)
      .filter(([k]) => k !== "grossSales")
      .reduce((s, [, v]) => s + v, 0);
    return {
      month,
      monthLabel: getMonthLabel(month),
      productCode: "ALL",
      medicaidRebatesPct: safe(data.Medicaid_Rebates),
      chargebacks340bPct: safe(data["340B_Chargebacks"]),
      commercialRebatesPct: safe(data.Commercial_Rebates),
      medicarePartDPct: safe(data.Medicare_Part_D),
      copayCardsPct: safe(data.Copay_Cards),
      returnsPct: safe(data.Returns),
      wholesalerFeesPct: safe(data.Wholesaler_Fees),
      promptPayPct: safe(data.Prompt_Pay),
      totalGtnPct: safe(total),
    };
  }).sort((a, b) => a.month - b.month);

  res.json({ kpis, topAlerts: topAlertsFormatted, heatmap, trendData });
});

// GET /gtn/products
router.get("/gtn/products", async (_req, res): Promise<void> => {
  const products = await db.select().from(productsTable);
  res.json(products);
});

// GET /gtn/monthly-data
router.get("/gtn/monthly-data", async (req, res): Promise<void> => {
  const parsed = ListMonthlyDataQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { productCode, startMonth, endMonth } = parsed.data;
  let query = db.select().from(monthlyDataTable).$dynamic();

  const conditions = [];
  if (productCode) conditions.push(eq(monthlyDataTable.productCode, productCode));
  if (startMonth) conditions.push(gte(monthlyDataTable.month, startMonth));
  if (endMonth) conditions.push(lte(monthlyDataTable.month, endMonth));

  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }

  const data = await query.orderBy(monthlyDataTable.productCode, monthlyDataTable.month);
  res.json(data);
});

// GET /gtn/reserve-data
router.get("/gtn/reserve-data", async (req, res): Promise<void> => {
  const parsed = ListReserveDataQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { productCode, reserveCategory, startMonth, endMonth } = parsed.data;
  let query = db.select().from(reserveDataTable).$dynamic();

  const conditions = [];
  if (productCode) conditions.push(eq(reserveDataTable.productCode, productCode));
  if (reserveCategory) conditions.push(eq(reserveDataTable.reserveCategory, reserveCategory));
  if (startMonth) conditions.push(gte(reserveDataTable.month, startMonth));
  if (endMonth) conditions.push(lte(reserveDataTable.month, endMonth));

  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }

  const data = await query.orderBy(reserveDataTable.productCode, reserveDataTable.reserveCategory, reserveDataTable.month);
  res.json(data);
});

// GET /gtn/heatmap
router.get("/gtn/heatmap", async (_req, res): Promise<void> => {
  const heatmapData = await db
    .select()
    .from(reserveDataTable)
    .where(eq(reserveDataTable.month, 24));

  const products = await db.select().from(productsTable);
  const productMap = Object.fromEntries(products.map(p => [p.code, p.name]));

  const result = heatmapData.map(rd => ({
    productCode: rd.productCode,
    productName: productMap[rd.productCode] ?? rd.productCode,
    reserveCategory: rd.reserveCategory,
    varianceDollars: rd.varianceDollars,
    variancePct: rd.variancePct,
    severity: Math.abs(rd.varianceDollars) >= 10_000_000 ? "critical"
      : Math.abs(rd.varianceDollars) >= 5_000_000 ? "high"
      : Math.abs(rd.varianceDollars) >= 1_000_000 ? "medium"
      : "low",
  }));

  res.json(result);
});

// GET /gtn/quarterly-heatmap
// Returns one cell per (product, quarter) summing reserve variance across all
// reserve categories for the quarter. Powers the dashboard's temporal heatmap.
router.get("/gtn/quarterly-heatmap", async (_req, res): Promise<void> => {
  const allReserveData = await db.select().from(reserveDataTable);
  const allAlerts = await db.select().from(alertsTable);
  const products = await db.select().from(productsTable);
  const productMap = Object.fromEntries(products.map(p => [p.code, p.name]));

  // month → { quarter, quarterLabel }
  function monthToQuarter(month: number): { quarter: string; quarterLabel: string } {
    const yearOffset = Math.floor((month - 1) / 12);
    const year = 2024 + yearOffset;
    const monthInYear = ((month - 1) % 12) + 1;
    const q = Math.ceil(monthInYear / 3);
    return { quarter: `${year}-Q${q}`, quarterLabel: `Q${q} ${year}` };
  }

  // (productCode, quarter) → { actual, forecast, variance, alertCount }
  const cellMap = new Map<string, {
    productCode: string;
    quarter: string;
    quarterLabel: string;
    varianceDollars: number;
    forecastDollars: number;
    alertCount: number;
  }>();

  for (const rd of allReserveData) {
    const { quarter, quarterLabel } = monthToQuarter(rd.month);
    const key = `${rd.productCode}|${quarter}`;
    const cell = cellMap.get(key) ?? {
      productCode: rd.productCode,
      quarter,
      quarterLabel,
      varianceDollars: 0,
      forecastDollars: 0,
      alertCount: 0,
    };
    cell.varianceDollars += rd.varianceDollars;
    cell.forecastDollars += rd.forecastReserveDollars;
    cellMap.set(key, cell);
  }

  for (const a of allAlerts) {
    const { quarter } = monthToQuarter(a.month);
    const key = `${a.productCode}|${quarter}`;
    const cell = cellMap.get(key);
    if (cell) cell.alertCount += 1;
  }

  const result = Array.from(cellMap.values()).map(c => {
    const variancePct = c.forecastDollars > 0 ? (c.varianceDollars / c.forecastDollars) * 100 : 0;
    const abs = Math.abs(c.varianceDollars);
    const severity =
      abs >= 10_000_000 ? "critical" :
      abs >= 5_000_000 ? "high" :
      abs >= 1_000_000 ? "medium" : "low";
    return {
      productCode: c.productCode,
      productName: productMap[c.productCode] ?? c.productCode,
      quarter: c.quarter,
      quarterLabel: c.quarterLabel,
      varianceDollars: c.varianceDollars,
      variancePct,
      severity,
      alertCount: c.alertCount,
    };
  });

  res.json(result);
});

// GET /gtn/period-kpis?months=N
// Leadership KPI snapshot for a selectable trailing window. Aggregates gross
// sales (monthly_data) and reserves (actual + forecast from reserve_data) over
// the last N months of the dataset and computes derived metrics:
//   - reserveVarianceDollars = reservesActual - reservesForecast
//   - gtnPctActual / gtnPctForecast (aggregate, weighted by gross)
//   - gtnDriftBps = (actual − forecast) × 100, basis points
router.get("/gtn/period-kpis", async (req, res): Promise<void> => {
  // Strict contract: invalid `months` returns 400 (consistent with /gtn/trend-data),
  // never silently falls back. The OpenAPI/zod schema enforces the {1,3,6,9,12}
  // enum and applies the default of 12 when the parameter is absent. Express
  // query params arrive as strings, so we coerce the value to Number before
  // parsing — non-numeric input becomes NaN which the literal union rejects.
  const rawMonths = req.query.months;
  const coerced = {
    ...(rawMonths !== undefined ? { months: Number(rawMonths) } : {}),
  };
  const parsed = GetPeriodKpisQueryParams.safeParse(coerced);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const months = parsed.data.months;

  // Dataset spans months 1..24; window is the trailing N months ending at 24.
  const endMonth = 24;
  const startMonth = Math.max(1, endMonth - months + 1);

  const monthly = await db
    .select()
    .from(monthlyDataTable)
    .where(and(gte(monthlyDataTable.month, startMonth), lte(monthlyDataTable.month, endMonth)));

  const reserves = await db
    .select()
    .from(reserveDataTable)
    .where(and(gte(reserveDataTable.month, startMonth), lte(reserveDataTable.month, endMonth)));

  const grossSales = monthly.reduce((s, r) => s + r.grossSalesDollars, 0);
  const reservesActual = reserves.reduce((s, r) => s + r.accruedReserveDollars, 0);
  const reservesForecast = reserves.reduce((s, r) => s + r.forecastReserveDollars, 0);

  const netSalesActual = grossSales - reservesActual;
  const netSalesForecast = grossSales - reservesForecast;
  const reserveVarianceDollars = reservesActual - reservesForecast;
  const reserveVariancePct = reservesForecast > 0 ? (reserveVarianceDollars / reservesForecast) * 100 : 0;
  const gtnPctActual = grossSales > 0 ? (reservesActual / grossSales) * 100 : 0;
  const gtnPctForecast = grossSales > 0 ? (reservesForecast / grossSales) * 100 : 0;
  const gtnDriftBps = (gtnPctActual - gtnPctForecast) * 100;

  const startMonthLabel = getMonthLabel(startMonth);
  const endMonthLabel = getMonthLabel(endMonth);
  const periodLabel = startMonth === endMonth
    ? endMonthLabel
    : `${startMonthLabel} – ${endMonthLabel}`;

  res.json({
    monthsCount: endMonth - startMonth + 1,
    periodLabel,
    startMonthLabel,
    endMonthLabel,
    grossSales,
    netSalesActual,
    netSalesForecast,
    reservesActual,
    reservesForecast,
    reserveVarianceDollars,
    reserveVariancePct,
    gtnPctActual,
    gtnPctForecast,
    gtnDriftBps,
  });
});

// GET /gtn/trend-data
router.get("/gtn/trend-data", async (req, res): Promise<void> => {
  const parsed = GetTrendDataQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { productCode } = parsed.data;

  let rdQuery = db.select().from(reserveDataTable).$dynamic();
  let mdQuery = db.select().from(monthlyDataTable).$dynamic();

  if (productCode) {
    rdQuery = rdQuery.where(eq(reserveDataTable.productCode, productCode));
    mdQuery = mdQuery.where(eq(monthlyDataTable.productCode, productCode));
  }

  const allReserveData = await rdQuery;
  const allMonthlyData = await mdQuery;

  const trendByMonth: Record<number, Record<string, number> & { grossSales: number }> = {};
  for (let m = 1; m <= 24; m++) {
    trendByMonth[m] = {
      grossSales: 0,
      Medicaid_Rebates: 0,
      "340B_Chargebacks": 0,
      Commercial_Rebates: 0,
      Medicare_Part_D: 0,
      Copay_Cards: 0,
      Returns: 0,
      Wholesaler_Fees: 0,
      Prompt_Pay: 0,
    };
  }

  for (const md of allMonthlyData) {
    trendByMonth[md.month].grossSales += md.grossSalesDollars;
  }

  for (const rd of allReserveData) {
    if (trendByMonth[rd.month]) {
      trendByMonth[rd.month][rd.reserveCategory] = (trendByMonth[rd.month][rd.reserveCategory] ?? 0) + rd.accruedReserveDollars;
    }
  }

  const result = Object.entries(trendByMonth).map(([monthStr, data]) => {
    const month = parseInt(monthStr);
    const gs = data.grossSales;
    const safe = (v: number) => gs > 0 ? (v / gs) * 100 : 0;
    const total = Object.entries(data)
      .filter(([k]) => k !== "grossSales")
      .reduce((s, [, v]) => s + v, 0);
    return {
      month,
      monthLabel: getMonthLabel(month),
      productCode: productCode ?? "ALL",
      medicaidRebatesPct: safe(data.Medicaid_Rebates),
      chargebacks340bPct: safe(data["340B_Chargebacks"]),
      commercialRebatesPct: safe(data.Commercial_Rebates),
      medicarePartDPct: safe(data.Medicare_Part_D),
      copayCardsPct: safe(data.Copay_Cards),
      returnsPct: safe(data.Returns),
      wholesalerFeesPct: safe(data.Wholesaler_Fees),
      promptPayPct: safe(data.Prompt_Pay),
      totalGtnPct: safe(total),
    };
  }).sort((a, b) => a.month - b.month);

  res.json(result);
});

// GET /gtn/channel-data
router.get("/gtn/channel-data", async (req, res): Promise<void> => {
  const parsed = ListChannelDataQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { productCode, month } = parsed.data;
  let query = db.select().from(channelDataTable).$dynamic();

  const conditions = [];
  if (productCode) conditions.push(eq(channelDataTable.productCode, productCode));
  if (month) conditions.push(eq(channelDataTable.month, month));

  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }

  const data = await query.orderBy(channelDataTable.productCode, channelDataTable.month);
  res.json(data);
});

export default router;
