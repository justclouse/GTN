import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  reserveDataTable,
  channelDataTable,
} from "@workspace/db";
import { eq, and, desc, sql } from "drizzle-orm";
import {
  ListAlertsQueryParams,
  GetAlertParams,
  UpdateAlertStatusParams,
  UpdateAlertStatusBody,
} from "@workspace/api-zod";
import { computeDecomposition } from "../lib/decomposition";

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
  if (status) conditions.push(eq(alertsTable.status, status));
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

  res.json({
    alert: {
      ...alert,
      ageDays: Math.floor((Date.now() - alert.detectedAt.getTime()) / 86400000),
      eventType: alert.eventType ?? null,
      eventDescription: alert.eventDescription ?? null,
    },
    decomposition,
    channelBreakdown,
    monthlyTrend,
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
  });
});

export default router;
