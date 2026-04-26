import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  reserveDataTable,
  channelDataTable,
  monthlyDataTable,
} from "@workspace/db";
import { eq, and, desc, sql, notInArray } from "drizzle-orm";
import {
  ListAlertsQueryParams,
  GetAlertParams,
  UpdateAlertStatusParams,
  UpdateAlertStatusBody,
} from "@workspace/api-zod";
import { computeDecomposition, type VarianceDecomposition } from "../lib/decomposition";

function buildRecommendation(args: {
  varianceDollars: number;
  accruedReserve: number;
  forecastReserve: number;
  reserveCategoryLabel: string;
  monthlyGross: number;
  monthlyTotalReserves: number;
  decomposition: VarianceDecomposition;
}) {
  const {
    varianceDollars,
    accruedReserve,
    forecastReserve,
    reserveCategoryLabel,
    monthlyGross,
    monthlyTotalReserves,
    decomposition,
  } = args;

  // Action interpretation:
  //   varianceDollars > 0 → actual reserves > forecast (under-reserved) → INCREASE reserves → Net Sales DOWN
  //   varianceDollars < 0 → actual reserves < forecast (over-reserved)  → RELEASE reserves  → Net Sales UP
  //   varianceDollars === 0 → no adjustment needed; default to RELEASE label (no-op)
  const action = varianceDollars > 0 ? "INCREASE" : varianceDollars < 0 ? "RELEASE" : "RELEASE";
  const netSalesImpact = -varianceDollars; // sign-flipped: unfavorable variance reduces net sales

  // Net sales scenarios. Same gross. Total reserves change only by this category's delta.
  const totalReservesActual = monthlyTotalReserves;
  const totalReservesForecast = monthlyTotalReserves - varianceDollars;
  const netSalesActual = monthlyGross - totalReservesActual;
  const netSalesForecast = monthlyGross - totalReservesForecast;
  const netSalesActualPct = monthlyGross > 0 ? (netSalesActual / monthlyGross) * 100 : 0;
  const netSalesForecastPct = monthlyGross > 0 ? (netSalesForecast / monthlyGross) * 100 : 0;

  const actualReserveRatePct = monthlyGross > 0 ? (accruedReserve / monthlyGross) * 100 : 0;
  const forecastReserveRatePct = monthlyGross > 0 ? (forecastReserve / monthlyGross) * 100 : 0;

  // Top drivers from decomposition
  const driverLabels: Record<string, string> = {
    volumeEffect: "Volume change (units)",
    priceEffect: "Price change (WAC)",
    channelMixEffect: "Channel mix shift",
    rateEffect: "Reserve rate change",
    timingEffect: "Timing of payments",
  };
  const driverList: Array<{ label: string; dollars: number }> = (
    [
      ["volumeEffect", decomposition.volumeEffect],
      ["priceEffect", decomposition.priceEffect],
      ["channelMixEffect", decomposition.channelMixEffect],
      ["rateEffect", decomposition.rateEffect],
      ["timingEffect", decomposition.timingEffect],
    ] as Array<[keyof VarianceDecomposition, number]>
  )
    .map(([k, v]) => ({ label: driverLabels[k as string] ?? String(k), dollars: v }))
    .filter((d) => Math.abs(d.dollars) >= 50_000)
    .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars))
    .slice(0, 3);

  // Plain-English rationale grounded in the largest driver
  const top = driverList[0];
  const directionWord = (varianceDollars > 0 ? "higher" : "lower");
  const topDriverPhrase = top
    ? `${top.label.toLowerCase()} drove ${formatDollarsSimple(Math.abs(top.dollars))} of the variance`
    : `the actuals came in ${directionWord} than forecast`;

  const actionPhrase = action === "INCREASE"
    ? `Recommend booking an additional ${formatDollarsSimple(Math.abs(varianceDollars))} in ${reserveCategoryLabel} reserves. This will reduce reported net sales for the period by the same amount.`
    : `Recommend releasing ${formatDollarsSimple(Math.abs(varianceDollars))} of over-accrued ${reserveCategoryLabel} reserves. This will increase reported net sales for the period by the same amount.`;

  const rationale = `${reserveCategoryLabel} actuals came in ${directionWord} than forecast — ${topDriverPhrase}. ${actionPhrase}`;

  return {
    action,
    varianceDollars,
    netSalesImpact,
    grossSales: monthlyGross,
    actualReserve: accruedReserve,
    forecastReserve,
    actualReserveRatePct,
    forecastReserveRatePct,
    totalReservesActual,
    totalReservesForecast,
    netSalesActual,
    netSalesForecast,
    netSalesActualPct,
    netSalesForecastPct,
    topDrivers: driverList,
    rationale,
  };
}

function formatDollarsSimple(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

const router: IRouter = Router();

// GET /alerts
router.get("/alerts", async (req, res): Promise<void> => {
  const parsed = ListAlertsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { severity, status, productCode } = parsed.data;
  let query = db.select().from(alertsTable).$dynamic();

  const conditions = [];
  if (severity) conditions.push(eq(alertsTable.severity, severity));
  if (status) {
    if (status === "open") {
      // "Open" = anything that isn't already closed out — covers new + under_review
      conditions.push(notInArray(alertsTable.status, ["resolved", "dismissed"]));
    } else {
      conditions.push(eq(alertsTable.status, status));
    }
  }
  if (productCode) conditions.push(eq(alertsTable.productCode, productCode));

  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }

  const alerts = await query.orderBy(desc(sql`abs(${alertsTable.varianceDollars})`));

  const result = alerts.map(a => ({
    ...a,
    ageDays: Math.floor((Date.now() - a.detectedAt.getTime()) / 86400000),
    eventType: a.eventType ?? null,
    eventDescription: a.eventDescription ?? null,
    rateChangeReason: a.rateChangeReason ?? null,
    rateDriftType: a.rateDriftType ?? null,
  }));

  res.json(result);
});

// GET /alerts/:id
router.get("/alerts/:id", async (req, res): Promise<void> => {
  const params = GetAlertParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);

  const [alert] = await db.select().from(alertsTable).where(eq(alertsTable.id, id));
  if (!alert) {
    res.status(404).json({ error: "Alert not found" });
    return;
  }

  const decomposition = await computeDecomposition(
    alert.productCode,
    alert.reserveCategory,
    alert.month
  );

  const channelBreakdown = await db
    .select()
    .from(channelDataTable)
    .where(
      and(
        eq(channelDataTable.productCode, alert.productCode),
        eq(channelDataTable.month, alert.month)
      )
    );

  const monthlyTrend = await db
    .select()
    .from(reserveDataTable)
    .where(
      and(
        eq(reserveDataTable.productCode, alert.productCode),
        eq(reserveDataTable.reserveCategory, alert.reserveCategory)
      )
    )
    .orderBy(reserveDataTable.month);

  // Pull the period's monthly snapshot for net-sales context
  const [monthly] = await db
    .select()
    .from(monthlyDataTable)
    .where(
      and(
        eq(monthlyDataTable.productCode, alert.productCode),
        eq(monthlyDataTable.month, alert.month)
      )
    );

  // Pull the specific category reserve row so we have the actual accrued + forecast
  const [reserve] = await db
    .select()
    .from(reserveDataTable)
    .where(
      and(
        eq(reserveDataTable.productCode, alert.productCode),
        eq(reserveDataTable.reserveCategory, alert.reserveCategory),
        eq(reserveDataTable.month, alert.month)
      )
    );

  const recommendation = buildRecommendation({
    varianceDollars: alert.varianceDollars,
    accruedReserve: reserve?.accruedReserveDollars ?? 0,
    forecastReserve: reserve?.forecastReserveDollars ?? 0,
    reserveCategoryLabel: alert.reserveCategory.replace(/_/g, " "),
    monthlyGross: monthly?.grossSalesDollars ?? 0,
    monthlyTotalReserves: monthly?.totalReserveDollars ?? 0,
    decomposition,
  });

  res.json({
    alert: {
      ...alert,
      ageDays: Math.floor((Date.now() - alert.detectedAt.getTime()) / 86400000),
      eventType: alert.eventType ?? null,
      eventDescription: alert.eventDescription ?? null,
      rateChangeReason: alert.rateChangeReason ?? null,
      rateDriftType: alert.rateDriftType ?? null,
    },
    decomposition,
    channelBreakdown,
    monthlyTrend,
    recommendation,
  });
});

// PATCH /alerts/:id/status
router.patch("/alerts/:id/status", async (req, res): Promise<void> => {
  const params = UpdateAlertStatusParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const body = UpdateAlertStatusBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);

  const [updated] = await db
    .update(alertsTable)
    .set({ status: body.data.status })
    .where(eq(alertsTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Alert not found" });
    return;
  }

  res.json({
    ...updated,
    ageDays: Math.floor((Date.now() - updated.detectedAt.getTime()) / 86400000),
    eventType: updated.eventType ?? null,
    eventDescription: updated.eventDescription ?? null,
    rateChangeReason: updated.rateChangeReason ?? null,
    rateDriftType: updated.rateDriftType ?? null,
  });
});

export default router;
