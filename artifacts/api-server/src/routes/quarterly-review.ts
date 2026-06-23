import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  monthlyDataTable,
  reserveDataTable,
  reserveDecisionsTable,
} from "@workspace/db";
import { eq, and, gte, lte, desc } from "drizzle-orm";
import { computeDecomposition, type VarianceDecomposition } from "../lib/decomposition";
import {
  loadSnapshot,
  runSentinel,
  buildAlertIndex,
  categoryLabel as agentCategoryLabel,
} from "../lib/agents";

const router: IRouter = Router();

// ──────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────

/** Month 1 = Jan 2024 → quarterId like "2025-Q4" */
function monthToQuarter(month: number): { quarter: string; quarterLabel: string } {
  const yearOffset = Math.floor((month - 1) / 12);
  const year = 2024 + yearOffset;
  const monthInYear = ((month - 1) % 12) + 1;
  const q = Math.ceil(monthInYear / 3);
  return { quarter: `${year}-Q${q}`, quarterLabel: `Q${q} ${year}` };
}

/** Inverse: quarter "2025-Q4" → months 22-24 */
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

function formatDollarsSimple(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Month index (1 = Jan 2024) → "Mon YYYY" */
function monthIndexToLabel(month: number): string {
  const yearOffset = Math.floor((month - 1) / 12);
  const year = 2024 + yearOffset;
  const monthInYear = (month - 1) % 12;
  return `${MONTH_NAMES[monthInYear]} ${year}`;
}

const DRIVER_LABELS: Record<keyof VarianceDecomposition, string> = {
  volumeEffect: "Volume change (units)",
  priceEffect: "Price change (WAC)",
  channelMixEffect: "Channel mix shift",
  rateEffect: "Reserve rate change",
  timingEffect: "Timing of payments",
  totalVariance: "",
};

/** Classify a signed dollar variance into INCREASE / RELEASE / NO_CHANGE */
function classifyAction(varianceDollars: number): string {
  if (Math.abs(varianceDollars) < 50_000) return "NO_CHANGE";
  return varianceDollars > 0 ? "INCREASE" : "RELEASE";
}

/** Pick the dominant driver from a single decomposition */
function dominantDriverKey(d: VarianceDecomposition): keyof VarianceDecomposition {
  const keys: Array<keyof VarianceDecomposition> = [
    "volumeEffect",
    "priceEffect",
    "channelMixEffect",
    "rateEffect",
    "timingEffect",
  ];
  return keys.reduce((best, k) => (Math.abs(d[k]) > Math.abs(d[best]) ? k : best), keys[0]);
}

// ──────────────────────────────────────────────────────────────────────────
// Build a quarterly review object from raw data
// ──────────────────────────────────────────────────────────────────────────

async function buildQuarterlyReview(quarter: string): Promise<any | null> {
  const range = quarterToMonthRange(quarter);
  if (!range) return null;
  const { startMonth, endMonth } = range;
  const { quarterLabel } = monthToQuarter(startMonth);

  // Pull alerts for this quarter — sort by absolute variance so largest releases
  // are surfaced alongside largest accruals.
  const alertsRaw = await db
    .select()
    .from(alertsTable)
    .where(and(gte(alertsTable.month, startMonth), lte(alertsTable.month, endMonth)));
  const alerts = [...alertsRaw].sort(
    (a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars),
  );

  // Pull monthly snapshots for the quarter for net-sales math
  const monthly = await db
    .select()
    .from(monthlyDataTable)
    .where(and(gte(monthlyDataTable.month, startMonth), lte(monthlyDataTable.month, endMonth)));

  // Pull reserve_data rows for the quarter — drives by-product / by-category breakouts
  const reserveRows = await db
    .select()
    .from(reserveDataTable)
    .where(and(gte(reserveDataTable.month, startMonth), lte(reserveDataTable.month, endMonth)));

  const grossSales = monthly.reduce((s, m) => s + m.grossSalesDollars, 0);
  const totalReservesActual = reserveRows.reduce((s, r) => s + r.accruedReserveDollars, 0);
  const totalReservesForecast = reserveRows.reduce((s, r) => s + r.forecastReserveDollars, 0);
  const totalVariance = totalReservesActual - totalReservesForecast;

  // Compute variance contribution per alert via decomposition for driver attribution
  type DriverContribution = {
    alertId: number;
    productCode: string;
    productName: string;
    reserveCategory: string;
    monthLabel: string;
    dollars: number;
    rateChangeReason: string | null;
    rateDriftType: string | null;
  };
  const driverTotals: Partial<Record<keyof VarianceDecomposition, {
    dollars: number;
    products: Set<string>;
    contributions: DriverContribution[];
  }>> = {};
  const topDriverByProduct = new Map<string, { key: keyof VarianceDecomposition; dollars: number }>();
  const alertsByProduct = new Map<string, number[]>();
  const alertsByCategory = new Map<string, { ids: number[] }>();

  for (const a of alerts) {
    const decomp = await computeDecomposition(a.productCode, a.reserveCategory, a.month);

    // Aggregate drivers (signed) + record per-alert contribution so users can drill down.
    // Every alert contributes to every driver — keep them all so contributions[] exactly
    // reconciles to driver.dollars (the central traceability promise).
    (Object.keys(DRIVER_LABELS) as Array<keyof VarianceDecomposition>).forEach((k) => {
      if (k === "totalVariance") return;
      const v = decomp[k];
      if (!driverTotals[k]) driverTotals[k] = { dollars: 0, products: new Set(), contributions: [] };
      driverTotals[k]!.dollars += v;
      if (Math.abs(v) >= 250_000) driverTotals[k]!.products.add(a.productCode);
      driverTotals[k]!.contributions.push({
        alertId: a.id,
        productCode: a.productCode,
        productName: a.productName,
        reserveCategory: a.reserveCategory,
        monthLabel: a.monthLabel,
        dollars: v,
        // Only the rate driver carries the rate-change reason / drift type —
        // other drivers (volume, price, channel mix, timing) shouldn't surface
        // a "why the rate moved" caption on their contributions.
        rateChangeReason: k === "rateEffect" ? a.rateChangeReason ?? null : null,
        rateDriftType: k === "rateEffect" ? a.rateDriftType ?? null : null,
      });
    });

    const topKey = dominantDriverKey(decomp);
    const topDollars = decomp[topKey];
    const cur = topDriverByProduct.get(a.productCode);
    if (!cur || Math.abs(topDollars) > Math.abs(cur.dollars)) {
      topDriverByProduct.set(a.productCode, { key: topKey, dollars: topDollars });
    }

    const pAlerts = alertsByProduct.get(a.productCode) ?? [];
    pAlerts.push(a.id);
    alertsByProduct.set(a.productCode, pAlerts);

    const cAlerts = alertsByCategory.get(a.reserveCategory) ?? { ids: [] };
    cAlerts.ids.push(a.id);
    alertsByCategory.set(a.reserveCategory, cAlerts);
  }

  const netSalesActual = grossSales - totalReservesActual;
  const netSalesForecast = grossSales - totalReservesForecast;
  const gtnPctActual = grossSales > 0 ? (totalReservesActual / grossSales) * 100 : 0;
  const gtnPctForecast = grossSales > 0 ? (totalReservesForecast / grossSales) * 100 : 0;

  const action = totalVariance > 0 ? "INCREASE" : totalVariance < 0 ? "RELEASE" : "NO_CHANGE";
  const netSalesImpact = -totalVariance;

  // Top drivers — sort by abs dollars, threshold 500K
  // `key` is the stable machine identifier (matches VarianceDecomposition keys);
  // `label` is the human-readable copy. Clients should gate behavior on `key`.
  const topDrivers = Object.entries(driverTotals)
    .filter(([, v]) => v && Math.abs(v.dollars) >= 500_000)
    .map(([k, v]) => ({
      key: k as keyof VarianceDecomposition,
      label: DRIVER_LABELS[k as keyof VarianceDecomposition] ?? k,
      dollars: v!.dollars,
      productCodes: Array.from(v!.products),
      contributions: v!.contributions
        .slice()
        .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars)),
    }))
    .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars))
    .slice(0, 5);

  // Per-product breakdown — aggregate from reserve_data so every product in the
  // quarter shows up (not only those with alerts).
  const productGross = new Map<string, number>();
  // (productCode, month) → grossSales for the month-by-month drill-down
  const productMonthGross = new Map<string, number>();
  for (const m of monthly) {
    productGross.set(m.productCode, (productGross.get(m.productCode) ?? 0) + m.grossSalesDollars);
    productMonthGross.set(`${m.productCode}|${m.month}`, m.grossSalesDollars);
  }
  const productAgg = new Map<string, {
    productName: string;
    actual: number;
    forecast: number;
    variance: number;
  }>();
  // Map productCode → productName from alerts (every product has at least one alert in seed)
  const productNames = new Map<string, string>();
  for (const a of alerts) productNames.set(a.productCode, a.productName);
  // (productCode, month) → aggregated reserve metrics across all categories
  const productMonthAgg = new Map<string, { actual: number; forecast: number; variance: number }>();
  for (const r of reserveRows) {
    const cur = productAgg.get(r.productCode) ?? { productName: productNames.get(r.productCode) ?? r.productCode, actual: 0, forecast: 0, variance: 0 };
    cur.actual += r.accruedReserveDollars;
    cur.forecast += r.forecastReserveDollars;
    cur.variance += r.varianceDollars;
    productAgg.set(r.productCode, cur);

    const pmKey = `${r.productCode}|${r.month}`;
    const pm = productMonthAgg.get(pmKey) ?? { actual: 0, forecast: 0, variance: 0 };
    pm.actual += r.accruedReserveDollars;
    pm.forecast += r.forecastReserveDollars;
    pm.variance += r.varianceDollars;
    productMonthAgg.set(pmKey, pm);
  }
  const productBreakdown = Array.from(productAgg.entries())
    .map(([productCode, p]) => {
      const variancePct = p.forecast > 0 ? (p.variance / p.forecast) * 100 : 0;
      const top = topDriverByProduct.get(productCode);
      // Build month-by-month rows for traceability
      const monthRows = [];
      for (let m = startMonth; m <= endMonth; m++) {
        const pm = productMonthAgg.get(`${productCode}|${m}`);
        if (!pm) continue;
        monthRows.push({
          month: m,
          monthLabel: monthIndexToLabel(m),
          grossSalesDollars: productMonthGross.get(`${productCode}|${m}`) ?? 0,
          reservesActualDollars: pm.actual,
          reservesForecastDollars: pm.forecast,
          varianceDollars: pm.variance,
        });
      }
      return {
        productCode,
        productName: p.productName,
        netVarianceDollars: p.variance,
        variancePct,
        grossSalesDollars: productGross.get(productCode) ?? 0,
        reservesActualDollars: p.actual,
        reservesForecastDollars: p.forecast,
        action: classifyAction(p.variance),
        alertIds: alertsByProduct.get(productCode) ?? [],
        topReason: top ? DRIVER_LABELS[top.key] ?? "" : "—",
        monthRows,
      };
    })
    .sort((a, b) => Math.abs(b.netVarianceDollars) - Math.abs(a.netVarianceDollars));

  // Per-category breakdown — aggregate from reserve_data
  const categoryAgg = new Map<string, {
    actual: number;
    forecast: number;
    variance: number;
    products: Set<string>;
  }>();
  // (category, productCode) → per-product totals for the category drill-down
  const categoryProductAgg = new Map<string, { actual: number; forecast: number; variance: number }>();
  for (const r of reserveRows) {
    const cur = categoryAgg.get(r.reserveCategory) ?? { actual: 0, forecast: 0, variance: 0, products: new Set() };
    cur.actual += r.accruedReserveDollars;
    cur.forecast += r.forecastReserveDollars;
    cur.variance += r.varianceDollars;
    cur.products.add(r.productCode);
    categoryAgg.set(r.reserveCategory, cur);

    const cpKey = `${r.reserveCategory}|${r.productCode}`;
    const cp = categoryProductAgg.get(cpKey) ?? { actual: 0, forecast: 0, variance: 0 };
    cp.actual += r.accruedReserveDollars;
    cp.forecast += r.forecastReserveDollars;
    cp.variance += r.varianceDollars;
    categoryProductAgg.set(cpKey, cp);
  }
  const categoryBreakdown = Array.from(categoryAgg.entries())
    .map(([reserveCategory, c]) => {
      const variancePct = c.forecast > 0 ? (c.variance / c.forecast) * 100 : 0;
      const cAlerts = alertsByCategory.get(reserveCategory);
      const productRows = Array.from(c.products)
        .map((productCode) => {
          const cp = categoryProductAgg.get(`${reserveCategory}|${productCode}`)!;
          return {
            productCode,
            productName: productNames.get(productCode) ?? productCode,
            reservesActualDollars: cp.actual,
            reservesForecastDollars: cp.forecast,
            varianceDollars: cp.variance,
          };
        })
        .sort((a, b) => Math.abs(b.varianceDollars) - Math.abs(a.varianceDollars));
      return {
        reserveCategory,
        netVarianceDollars: c.variance,
        variancePct,
        reservesActualDollars: c.actual,
        reservesForecastDollars: c.forecast,
        action: classifyAction(c.variance),
        alertIds: cAlerts?.ids ?? [],
        productCodes: Array.from(c.products),
        productRows,
      };
    })
    .sort((a, b) => Math.abs(b.netVarianceDollars) - Math.abs(a.netVarianceDollars));

  // Compact alert list for the Material Alerts table
  const alertsSummary = alerts.map((a) => ({
    id: a.id,
    productCode: a.productCode,
    productName: a.productName,
    reserveCategory: a.reserveCategory,
    monthLabel: a.monthLabel,
    varianceDollars: a.varianceDollars,
    variancePct: a.variancePct,
    severity: a.severity,
    rateChangeReason: a.rateChangeReason ?? null,
    rateDriftType: a.rateDriftType ?? null,
  }));

  // Determine current/historical — current quarter = quarter containing the latest month with data
  const allMonths = (await db.select({ month: monthlyDataTable.month }).from(monthlyDataTable)).map((m) => m.month);
  const maxMonth = allMonths.length > 0 ? Math.max(...allMonths) : 1;
  const currentQ = monthToQuarter(maxMonth).quarter;
  const isCurrent = quarter === currentQ;

  // Pull stored decision (if any)
  const [decision] = await db
    .select()
    .from(reserveDecisionsTable)
    .where(eq(reserveDecisionsTable.quarter, quarter));

  // Build a computed rationale
  let rationale: string;
  if (decision?.rationale) {
    rationale = decision.rationale;
  } else if (alerts.length === 0) {
    rationale = `${quarterLabel} reserve actuals are tracking forecast — no material variances above the $1M / 5% threshold this quarter.`;
  } else {
    const topD = topDrivers[0];
    const topProd = productBreakdown[0];
    const driverPhrase = topD
      ? `${topD.label.toLowerCase()} contributed ${formatDollarsSimple(Math.abs(topD.dollars))}`
      : "multiple drivers";
    const productPhrase = topProd
      ? `largest exposure on ${topProd.productName} (${formatDollarsSimple(topProd.netVarianceDollars)})`
      : "";

    // If the top driver is a reserve rate change, surface *why* the rate moved
    // by pulling the largest *same-sign* contribution's rateChangeReason. We
    // only use a same-sign contribution to avoid the misleading case where the
    // top driver is unfavorable but the only contribution carrying a reason is
    // favorable (or vice-versa) — that would create a narrative mismatch.
    // Without this, the rationale reads "reserve rate change contributed
    // $11.1M" with no explanation of the underlying cause.
    let rateDriverDetail = "";
    if (topD && topD.key === "rateEffect") {
      const topRateContribution = topD.contributions.find(
        (c) => c.rateChangeReason && Math.sign(c.dollars) === Math.sign(topD.dollars),
      );
      if (topRateContribution?.rateChangeReason) {
        const driftLabel = topRateContribution.rateDriftType
          ? ` (${topRateContribution.rateDriftType.toLowerCase()})`
          : "";
        rateDriverDetail = ` Rate driver on ${topRateContribution.productName}${driftLabel}: ${topRateContribution.rateChangeReason}`;
      }
    }

    if (action === "INCREASE") {
      rationale = `${quarterLabel} actuals exceeded forecast by ${formatDollarsSimple(Math.abs(totalVariance))} across ${alerts.length} material variance${alerts.length > 1 ? "s" : ""} — ${driverPhrase}; ${productPhrase}. Recommend booking ${formatDollarsSimple(Math.abs(totalVariance))} of additional reserves, lowering reported net sales by the same amount.${rateDriverDetail}`;
    } else if (action === "RELEASE") {
      rationale = `${quarterLabel} actuals came in ${formatDollarsSimple(Math.abs(totalVariance))} below forecast across ${alerts.length} material variance${alerts.length > 1 ? "s" : ""} — ${driverPhrase}; ${productPhrase}. Recommend releasing ${formatDollarsSimple(Math.abs(totalVariance))} of over-accrued reserves, lifting reported net sales by the same amount.${rateDriverDetail}`;
    } else {
      rationale = `${quarterLabel}: net portfolio variance is essentially zero. No reserve adjustment needed.`;
    }
  }

  // Status — APPROVED if there's a decision, otherwise PENDING
  const status = decision?.status ?? "PENDING";

  // Agent Findings — run the Reserve Sentinel rules engine and surface the
  // findings whose quarter matches this review. Computed live so the findings
  // always agree with the Agent Center.
  const snap = await loadSnapshot();
  const alertIndex = await buildAlertIndex(snap);
  const sentinel = runSentinel(snap, alertIndex);
  const agentFindings = sentinel.findings
    .filter((f) => f.quarter === quarter)
    .map((f) => ({
      id: f.id,
      type: f.type,
      typeLabel: f.typeLabel,
      severity: f.severity,
      title: f.title,
      productCode: f.productCode,
      reserveCategoryLabel:
        f.reserveCategoryLabel ?? (f.reserveCategory ? agentCategoryLabel(f.reserveCategory) : null),
      metricLabel: f.metricLabel,
      metricValue: f.metricValue,
    }));

  // Decision History — every prior reserve decision on record, newest first.
  // Provides the audit-defensible "what did we decide and how did it land"
  // institutional memory directly on the quarterly review.
  const allDecisions = await db.select().from(reserveDecisionsTable);
  const decisionHistory = allDecisions
    .map((d) => ({
      quarter: d.quarter,
      quarterLabel: d.quarterLabel,
      action: d.action,
      status: d.status,
      totalAdjustmentDollars: d.totalAdjustmentDollars,
      netSalesImpactDollars: d.netSalesImpactDollars,
      approvedBy: d.approvedBy ?? null,
      approvedAt: d.approvedAt ? d.approvedAt.toISOString() : null,
      rationale: d.rationale ?? "",
    }))
    .sort((a, b) => (a.quarter < b.quarter ? 1 : a.quarter > b.quarter ? -1 : 0));

  return {
    quarter,
    quarterLabel,
    isCurrent,
    action: decision?.action ?? action,
    totalAdjustmentDollars: decision?.totalAdjustmentDollars ?? Math.abs(totalVariance),
    netSalesImpactDollars: decision?.netSalesImpactDollars ?? netSalesImpact,
    grossSalesDollars: grossSales,
    totalReservesActualDollars: totalReservesActual,
    totalReservesForecastDollars: totalReservesForecast,
    netSalesActualDollars: netSalesActual,
    netSalesForecastDollars: netSalesForecast,
    gtnPctActual,
    gtnPctForecast,
    rationale,
    topDrivers,
    productBreakdown,
    categoryBreakdown,
    alerts: alertsSummary,
    agentFindings,
    decisionHistory,
    status,
    approvedAt: decision?.approvedAt ? decision.approvedAt.toISOString() : null,
    approvedBy: decision?.approvedBy ?? null,
    alertCount: alerts.length,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Routes
// ──────────────────────────────────────────────────────────────────────────

// GET /quarterly-review/quarters
router.get("/quarterly-review/quarters", async (_req, res) => {
  // Determine all quarters present in alerts + decisions
  const months = (await db.select({ month: monthlyDataTable.month }).from(monthlyDataTable)).map((m) => m.month);
  const maxMonth = Math.max(...months, 0);
  const currentQ = monthToQuarter(maxMonth).quarter;

  // Build set of quarters: every quarter that has alerts, plus every stored decision's quarter, plus current
  const alerts = await db.select().from(alertsTable);
  const quarterSet = new Set<string>();
  alerts.forEach((a) => quarterSet.add(monthToQuarter(a.month).quarter));
  const decisions = await db.select().from(reserveDecisionsTable);
  decisions.forEach((d) => quarterSet.add(d.quarter));
  quarterSet.add(currentQ);

  const quarters = Array.from(quarterSet).sort().reverse(); // newest first

  const summaries: any[] = [];
  for (const q of quarters) {
    const range = quarterToMonthRange(q);
    if (!range) continue;
    const qAlerts = alerts.filter((a) => a.month >= range.startMonth && a.month <= range.endMonth);
    const totalVariance = qAlerts.reduce((s, a) => s + a.varianceDollars, 0);
    const action = totalVariance > 0 ? "INCREASE" : totalVariance < 0 ? "RELEASE" : "NO_CHANGE";
    const decision = decisions.find((d) => d.quarter === q);
    summaries.push({
      quarter: q,
      quarterLabel: monthToQuarter(range.startMonth).quarterLabel,
      action: decision?.action ?? action,
      totalAdjustmentDollars: decision?.totalAdjustmentDollars ?? Math.abs(totalVariance),
      netSalesImpactDollars: decision?.netSalesImpactDollars ?? -totalVariance,
      status: decision?.status ?? "PENDING",
      approvedAt: decision?.approvedAt ? decision.approvedAt.toISOString() : null,
      approvedBy: decision?.approvedBy ?? null,
      alertCount: qAlerts.length,
      isCurrent: q === currentQ,
    });
  }

  res.json(summaries);
});

// GET /quarterly-review/:quarter
router.get("/quarterly-review/:quarter", async (req, res): Promise<void> => {
  const review = await buildQuarterlyReview(req.params.quarter);
  if (!review) {
    res.status(404).json({ error: "Quarter not found" });
    return;
  }
  res.json(review);
});

// POST /quarterly-review/:quarter/approve
router.post("/quarterly-review/:quarter/approve", async (req, res): Promise<void> => {
  const review = await buildQuarterlyReview(req.params.quarter);
  if (!review) {
    res.status(404).json({ error: "Quarter not found" });
    return;
  }

  // Upsert: if exists, update; else insert
  const [existing] = await db
    .select()
    .from(reserveDecisionsTable)
    .where(eq(reserveDecisionsTable.quarter, review.quarter));

  const payload = {
    quarter: review.quarter,
    quarterLabel: review.quarterLabel,
    action: review.action,
    totalAdjustmentDollars: review.totalAdjustmentDollars,
    netSalesImpactDollars: review.netSalesImpactDollars,
    rationale: review.rationale,
    status: "APPROVED",
    approvedAt: new Date(),
    approvedBy: "Jane Doe",
  };

  if (existing) {
    await db.update(reserveDecisionsTable).set(payload).where(eq(reserveDecisionsTable.id, existing.id));
  } else {
    await db.insert(reserveDecisionsTable).values(payload);
  }

  const refreshed = await buildQuarterlyReview(review.quarter);
  res.json(refreshed);
});

export default router;
