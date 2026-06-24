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

export const businessEventsTable = pgTable("business_events", {
  id: serial("id").primaryKey(),
  eventId: text("event_id").notNull().unique(), // e.g. "BE-2025-CARD-001"
  eventType: text("event_type").notNull(),
  eventMonth: integer("event_month").notNull(), // index relative to Jan 2024 = 1
  eventDateLabel: text("event_date_label").notNull(), // e.g. "October 1, 2025"
  productCode: text("product_code").notNull(),
  reserveCategory: text("reserve_category").notNull(),
  source: text("source").notNull(), // e.g. "Contract Master", "Internal Methodology Log"
  sourceRef: text("source_ref").notNull(), // e.g. "CTR-2024-CARD-01"
  description: text("description").notNull(),
  taggedBy: text("tagged_by").notNull(),
  taggedAtLabel: text("tagged_at_label").notNull(), // pre-formatted date
  confidence: text("confidence").notNull(), // High | Medium | Low
  // Comma-separated alert ids this event drives — kept as text for portability.
  linkedAlertIds: text("linked_alert_ids").notNull().default(""),
  // Auditors care about methodology consistency: flag events that change
  // methodology so the audit pack can surface them in the Exec Summary.
  isMethodologyChange: boolean("is_methodology_change").notNull().default(false),
  recurring: boolean("recurring").notNull().default(false),
});

export const insertBusinessEventSchema = createInsertSchema(businessEventsTable).omit({ id: true });
export type InsertBusinessEvent = z.infer<typeof insertBusinessEventSchema>;
export type BusinessEvent = typeof businessEventsTable.$inferSelect;

export const decisionReviewsTable = pgTable("decision_reviews", {
  id: serial("id").primaryKey(),
  quarter: text("quarter").notNull(), // FK by quarter id (matches reserve_decisions.quarter)
  reviewerName: text("reviewer_name").notNull(),
  reviewerRole: text("reviewer_role").notNull(),
  // RECOMMENDED | CONCURRED | APPROVED
  action: text("action").notNull(),
  comments: text("comments").notNull().default(""),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
  // Display order in the trail (1 = first reviewer, last = approver)
  sequence: integer("sequence").notNull(),
});

export const insertDecisionReviewSchema = createInsertSchema(decisionReviewsTable).omit({ id: true });
export type InsertDecisionReview = z.infer<typeof insertDecisionReviewSchema>;
export type DecisionReview = typeof decisionReviewsTable.$inferSelect;

// ──────────────────────────────────────────────────────────────────────────
// Phase 6 — Reserve Intelligence Agents
// ──────────────────────────────────────────────────────────────────────────

// Rate Adjustment Agent recommendations are COMPUTED live from reserve_data, but
// the human decision on each recommendation (accept / dismiss / send-for-review)
// is persisted here as a status overlay keyed by a stable recommendation key
// (e.g. "CARD|Commercial_Rebates"). On read, the engine recomputes the
// recommendation and merges the stored status.
export const agentRecommendationsTable = pgTable("agent_recommendations", {
  id: serial("id").primaryKey(),
  recKey: text("rec_key").notNull().unique(), // `${productCode}|${reserveCategory}`
  productCode: text("product_code").notNull(),
  reserveCategory: text("reserve_category").notNull(),
  // OPEN | ACCEPTED | DISMISSED | IN_REVIEW
  status: text("status").notNull().default("OPEN"),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertAgentRecommendationSchema = createInsertSchema(agentRecommendationsTable).omit({ id: true, createdAt: true });
export type InsertAgentRecommendation = z.infer<typeof insertAgentRecommendationSchema>;
export type AgentRecommendation = typeof agentRecommendationsTable.$inferSelect;

// Outcome Learning Agent — institutional memory of reserve decisions and how
// they turned out. Seeded for prior approved quarters; new approvals append.
export const decisionOutcomesTable = pgTable("decision_outcomes", {
  id: serial("id").primaryKey(),
  quarter: text("quarter").notNull(), // e.g. "2025-Q3"
  quarterLabel: text("quarter_label").notNull(),
  productCode: text("product_code").notNull(),
  productName: text("product_name").notNull(),
  reserveCategory: text("reserve_category").notNull(),
  recommendation: text("recommendation").notNull(), // what the agent recommended
  approvedAction: text("approved_action").notNull(), // INCREASE | RELEASE | NO_CHANGE
  approvedAmountDollars: real("approved_amount_dollars").notNull(),
  approver: text("approver").notNull(),
  approvalDateLabel: text("approval_date_label").notNull(),
  actualOutcome: text("actual_outcome").notNull(), // narrative of what happened after
  varianceAfterDecisionBps: real("variance_after_decision_bps").notNull(), // residual drift after the decision
  // CORRECT | OVER_RESERVED | UNDER_RESERVED | STILL_EVALUATING
  decisionQuality: text("decision_quality").notNull(),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertDecisionOutcomeSchema = createInsertSchema(decisionOutcomesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDecisionOutcome = z.infer<typeof insertDecisionOutcomeSchema>;
export type DecisionOutcome = typeof decisionOutcomesTable.$inferSelect;

// Ingestion audit trail — one row per successful load of the source datasets
// into the computed core tables (whether from the committed CSVs at seed time
// or from an operator upload via the Data Intake page).
export const ingestionRunsTable = pgTable("ingestion_runs", {
  id: serial("id").primaryKey(),
  // "seed" (disk CSVs at startup) | "upload" (Data Intake page)
  source: text("source").notNull(),
  status: text("status").notNull().default("SUCCESS"), // SUCCESS | FAILED
  productCount: integer("product_count").notNull().default(0),
  monthlyRowCount: integer("monthly_row_count").notNull().default(0),
  reserveRowCount: integer("reserve_row_count").notNull().default(0),
  channelRowCount: integer("channel_row_count").notNull().default(0),
  alertCount: integer("alert_count").notNull().default(0),
  eventCount: integer("event_count").notNull().default(0),
  note: text("note").notNull().default(""),
  ranBy: text("ran_by"),
  ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertIngestionRunSchema = createInsertSchema(ingestionRunsTable).omit({ id: true, ranAt: true });
export type InsertIngestionRun = z.infer<typeof insertIngestionRunSchema>;
export type IngestionRun = typeof ingestionRunsTable.$inferSelect;

export const seededTable = pgTable("seeded", {
  id: serial("id").primaryKey(),
  done: boolean("done").notNull().default(false),
  // Bumped whenever the seed payload (events, products, decisions, etc.) changes
  // so the seeder knows to wipe & re-seed instead of returning early.
  version: text("version").notNull().default(""),
});
