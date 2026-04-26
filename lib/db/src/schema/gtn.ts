import { pgTable, text, serial, integer, real, timestamp, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const productsTable = pgTable("products", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  therapeuticArea: text("therapeutic_area").notNull(),
  annualCostPerPatient: real("annual_cost_per_patient").notNull(),
  primaryChannels: text("primary_channels").notNull(),
});

export const insertProductSchema = createInsertSchema(productsTable).omit({ id: true });
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type Product = typeof productsTable.$inferSelect;

export const monthlyDataTable = pgTable("monthly_data", {
  id: serial("id").primaryKey(),
  productCode: text("product_code").notNull(),
  month: integer("month").notNull(),
  grossSalesUnits: real("gross_sales_units").notNull(),
  grossSalesDollars: real("gross_sales_dollars").notNull(),
  wac: real("wac").notNull(),
  totalReserveDollars: real("total_reserve_dollars").notNull(),
  netSalesDollars: real("net_sales_dollars").notNull(),
  gtnPct: real("gtn_pct").notNull(),
});

export const insertMonthlyDataSchema = createInsertSchema(monthlyDataTable).omit({ id: true });
export type InsertMonthlyData = z.infer<typeof insertMonthlyDataSchema>;
export type MonthlyData = typeof monthlyDataTable.$inferSelect;

export const reserveDataTable = pgTable("reserve_data", {
  id: serial("id").primaryKey(),
  productCode: text("product_code").notNull(),
  reserveCategory: text("reserve_category").notNull(),
  month: integer("month").notNull(),
  accruedReserveDollars: real("accrued_reserve_dollars").notNull(),
  actualPaidDollars: real("actual_paid_dollars").notNull(),
  reserveRatePct: real("reserve_rate_pct").notNull(),
  forecastReserveDollars: real("forecast_reserve_dollars").notNull(),
  varianceDollars: real("variance_dollars").notNull(),
  variancePct: real("variance_pct").notNull(),
});

export const insertReserveDataSchema = createInsertSchema(reserveDataTable).omit({ id: true });
export type InsertReserveData = z.infer<typeof insertReserveDataSchema>;
export type ReserveData = typeof reserveDataTable.$inferSelect;

export const channelDataTable = pgTable("channel_data", {
  id: serial("id").primaryKey(),
  productCode: text("product_code").notNull(),
  channel: text("channel").notNull(),
  month: integer("month").notNull(),
  units: real("units").notNull(),
  dollars: real("dollars").notNull(),
  channelMixPct: real("channel_mix_pct").notNull(),
});

export const insertChannelDataSchema = createInsertSchema(channelDataTable).omit({ id: true });
export type InsertChannelData = z.infer<typeof insertChannelDataSchema>;
export type ChannelData = typeof channelDataTable.$inferSelect;

export const alertsTable = pgTable("alerts", {
  id: serial("id").primaryKey(),
  productCode: text("product_code").notNull(),
  productName: text("product_name").notNull(),
  reserveCategory: text("reserve_category").notNull(),
  month: integer("month").notNull(),
  monthLabel: text("month_label").notNull(),
  varianceDollars: real("variance_dollars").notNull(),
  variancePct: real("variance_pct").notNull(),
  severity: text("severity").notNull(),
  status: text("status").notNull().default("new"),
  detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
  eventType: text("event_type"),
  eventDescription: text("event_description"),
  rateChangeReason: text("rate_change_reason"),
  // STATUTORY | CONTRACT | PROGRAM | METHODOLOGY | MIX | UTILIZATION
  rateDriftType: text("rate_drift_type"),
});

export const insertAlertSchema = createInsertSchema(alertsTable).omit({ id: true, detectedAt: true });
export type InsertAlert = z.infer<typeof insertAlertSchema>;
export type Alert = typeof alertsTable.$inferSelect;

export const reserveDecisionsTable = pgTable("reserve_decisions", {
  id: serial("id").primaryKey(),
  quarter: text("quarter").notNull().unique(), // e.g. "2025-Q4"
  quarterLabel: text("quarter_label").notNull(), // e.g. "Q4 2025"
  action: text("action").notNull(), // "INCREASE" | "RELEASE" | "NO_ACTION"
  totalAdjustmentDollars: real("total_adjustment_dollars").notNull(),
  netSalesImpactDollars: real("net_sales_impact_dollars").notNull(),
  rationale: text("rationale").notNull(),
  status: text("status").notNull().default("PENDING"), // PENDING | APPROVED
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: text("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertReserveDecisionSchema = createInsertSchema(reserveDecisionsTable).omit({ id: true, createdAt: true });
export type InsertReserveDecision = z.infer<typeof insertReserveDecisionSchema>;
export type ReserveDecision = typeof reserveDecisionsTable.$inferSelect;

export const seededTable = pgTable("seeded", {
  id: serial("id").primaryKey(),
  done: boolean("done").notNull().default(false),
  // Bumped whenever the seed payload (events, products, decisions, etc.) changes
  // so the seeder knows to wipe & re-seed instead of returning early.
  version: text("version").notNull().default(""),
});
