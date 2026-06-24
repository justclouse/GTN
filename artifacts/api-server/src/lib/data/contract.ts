import { z } from "zod/v4";

/**
 * GTN Reserves — Input Data Contract
 * ----------------------------------
 * This module is the single, documented, swappable interface between the
 * GTN Reserves Co-Pilot and whatever produces its source data. Today that
 * source is a set of authored mock CSV files (see `data/*.csv`); in
 * production it is intended to be a core ontology surfaced through Palantir
 * AIP. Everything the application shows (reserves, variances, alerts, agent
 * findings) is COMPUTED from these inputs by the ingestion engine — so
 * replacing the files (or pointing the loader at the ontology) re-derives the
 * entire app with no other code changes.
 *
 * Six input datasets, each a flat fact/dimension table:
 *   products          — product master (dimension)
 *   sales             — gross sales by product × month (fact)
 *   channel_sales     — gross sales by product × month × channel (fact)
 *   reserve_actuals   — realized GTN reserve accruals/payments by product × month × category (fact)
 *   reserve_forecast  — forecasted reserve dollars by product × month × category (fact)
 *   business_events   — real-world causes (contract/statutory/program changes) (dimension)
 *
 * CSV columns are snake_case (ontology-friendly); the ingestion engine maps
 * them to the camelCase DB tables. Numbers/booleans arrive as strings from CSV
 * and are coerced + validated here.
 */

// Reusable column types for CSV-sourced (string) values.
const num = z.coerce.number();
const nonNegNum = z.coerce.number().min(0);
const int = z.coerce.number().int();
const str = z.string().trim().min(1);

// CSV booleans: accept true/false/1/0/yes/no/y/n (case-insensitive). A blank
// cell is the documented "false" convention (most rows leave recurring /
// is_methodology_change empty). Any non-blank token outside the accepted set is
// rejected rather than silently coerced to false — a typo'd boolean must
// surface as a validation error, not corrupt the recurring/methodology
// classification that drives forward-risk logic.
const TRUE_TOKENS = ["true", "1", "yes", "y"];
const FALSE_TOKENS = ["false", "0", "no", "n", ""];
const csvBool = z
  .union([z.boolean(), z.string()])
  .superRefine((v, ctx) => {
    if (typeof v === "boolean") return;
    const t = v.trim().toLowerCase();
    if (!TRUE_TOKENS.includes(t) && !FALSE_TOKENS.includes(t)) {
      ctx.addIssue({
        code: "custom",
        message: `Invalid boolean "${v}" — expected one of true/false/1/0/yes/no (or blank for false)`,
      });
    }
  })
  .transform((v: boolean | string) => {
    if (typeof v === "boolean") return v;
    return TRUE_TOKENS.includes(v.trim().toLowerCase());
  });

// Closed enums shared with the rest of the app.
export const RATE_DRIFT_TYPES = [
  "STATUTORY",
  "CONTRACT",
  "PROGRAM",
  "METHODOLOGY",
  "MIX",
  "UTILIZATION",
] as const;

export const CONFIDENCE_LEVELS = ["High", "Medium", "Low"] as const;

// ──────────────────────────────────────────────────────────────────────────
// Row schemas (one per input file). Field names == CSV header names.
// ──────────────────────────────────────────────────────────────────────────

export const productRowSchema = z.object({
  code: str,
  name: str,
  therapeutic_area: str,
  annual_cost_per_patient: nonNegNum,
  primary_channels: z.string().trim(),
});

export const salesRowSchema = z.object({
  product_code: str,
  month: int,
  gross_sales_units: nonNegNum,
  wac: nonNegNum,
  gross_sales_dollars: nonNegNum,
});

export const channelSalesRowSchema = z.object({
  product_code: str,
  month: int,
  channel: str,
  units: nonNegNum,
  dollars: nonNegNum,
});

export const reserveActualRowSchema = z.object({
  product_code: str,
  month: int,
  reserve_category: str,
  accrued_dollars: num,
  actual_paid_dollars: num,
});

export const reserveForecastRowSchema = z.object({
  product_code: str,
  month: int,
  reserve_category: str,
  forecast_dollars: num,
});

export const businessEventRowSchema = z.object({
  event_id: str,
  event_type: str,
  event_month: int,
  event_date_label: str,
  product_code: str,
  reserve_category: str,
  source: str,
  source_ref: str,
  description: z.string().trim(),
  rate_drift_type: z.enum(RATE_DRIFT_TYPES),
  rate_change_reason: z.string().trim(),
  tagged_by: str,
  tagged_at_label: str,
  confidence: z.enum(CONFIDENCE_LEVELS),
  is_methodology_change: csvBool,
  recurring: csvBool,
});

export type ProductRow = z.infer<typeof productRowSchema>;
export type SalesRow = z.infer<typeof salesRowSchema>;
export type ChannelSalesRow = z.infer<typeof channelSalesRowSchema>;
export type ReserveActualRow = z.infer<typeof reserveActualRowSchema>;
export type ReserveForecastRow = z.infer<typeof reserveForecastRowSchema>;
export type BusinessEventRow = z.infer<typeof businessEventRowSchema>;

// ──────────────────────────────────────────────────────────────────────────
// File specs — drive ingestion, templates, and the Data Intake UI contract
// display. `columns` mirrors the schema for human/UI documentation.
// ──────────────────────────────────────────────────────────────────────────

export interface ColumnSpec {
  name: string;
  type: "string" | "number" | "integer" | "boolean" | "enum";
  required: boolean;
  description: string;
  enumValues?: readonly string[];
}

export interface DataFileSpec {
  key: DataFileKey;
  filename: string;
  title: string;
  grain: string;
  description: string;
  columns: ColumnSpec[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: z.ZodType<any>;
}

export type DataFileKey =
  | "products"
  | "sales"
  | "channel_sales"
  | "reserve_actuals"
  | "reserve_forecast"
  | "business_events";

export const DATA_FILES: Record<DataFileKey, DataFileSpec> = {
  products: {
    key: "products",
    filename: "products.csv",
    title: "Products",
    grain: "one row per product",
    description: "Product master. The portfolio of marketed drugs being monitored.",
    schema: productRowSchema,
    columns: [
      { name: "code", type: "string", required: true, description: "Stable product code (e.g. CARD)." },
      { name: "name", type: "string", required: true, description: "Brand name (e.g. Eliquis)." },
      { name: "therapeutic_area", type: "string", required: true, description: "Therapeutic area." },
      { name: "annual_cost_per_patient", type: "number", required: true, description: "Annual cost per patient ($)." },
      { name: "primary_channels", type: "string", required: false, description: "Free-text channel summary." },
    ],
  },
  sales: {
    key: "sales",
    filename: "sales.csv",
    title: "Gross Sales",
    grain: "one row per product × month",
    description: "Gross sales fact: units, WAC, and gross dollars per product per month. The denominator for every reserve rate.",
    schema: salesRowSchema,
    columns: [
      { name: "product_code", type: "string", required: true, description: "FK → products.code." },
      { name: "month", type: "integer", required: true, description: "Month index, 1 = Jan 2024." },
      { name: "gross_sales_units", type: "number", required: true, description: "Units sold in the month." },
      { name: "wac", type: "number", required: true, description: "Wholesale acquisition cost ($/unit)." },
      { name: "gross_sales_dollars", type: "number", required: true, description: "Gross sales ($). Authoritative; ≈ units × WAC." },
    ],
  },
  channel_sales: {
    key: "channel_sales",
    filename: "channel_sales.csv",
    title: "Channel Sales",
    grain: "one row per product × month × channel",
    description: "Gross sales split by distribution channel. Drives channel mix and mix-shift attribution.",
    schema: channelSalesRowSchema,
    columns: [
      { name: "product_code", type: "string", required: true, description: "FK → products.code." },
      { name: "month", type: "integer", required: true, description: "Month index, 1 = Jan 2024." },
      { name: "channel", type: "string", required: true, description: "Channel (e.g. Commercial, 340B, Medicare_Part_D)." },
      { name: "units", type: "number", required: true, description: "Units in this channel for the month." },
      { name: "dollars", type: "number", required: true, description: "Gross dollars in this channel for the month." },
    ],
  },
  reserve_actuals: {
    key: "reserve_actuals",
    filename: "reserve_actuals.csv",
    title: "Reserve Actuals",
    grain: "one row per product × month × reserve category",
    description: "Realized GTN reserve accruals and payments per category (chargebacks, rebates, fees, returns, copay). The 'actual' side of every variance.",
    schema: reserveActualRowSchema,
    columns: [
      { name: "product_code", type: "string", required: true, description: "FK → products.code." },
      { name: "month", type: "integer", required: true, description: "Month index, 1 = Jan 2024." },
      { name: "reserve_category", type: "string", required: true, description: "GTN reserve category (e.g. Commercial_Rebates, 340B_Chargebacks)." },
      { name: "accrued_dollars", type: "number", required: true, description: "Reserve accrued (booked) this month ($)." },
      { name: "actual_paid_dollars", type: "number", required: true, description: "Reserve actually paid/settled this month ($)." },
    ],
  },
  reserve_forecast: {
    key: "reserve_forecast",
    filename: "reserve_forecast.csv",
    title: "Reserve Forecast",
    grain: "one row per product × month × reserve category",
    description: "Forecasted reserve dollars per category — the standing plan/assumption. The single source of truth for 'forecast'. Variance = actual accrued − forecast.",
    schema: reserveForecastRowSchema,
    columns: [
      { name: "product_code", type: "string", required: true, description: "FK → products.code." },
      { name: "month", type: "integer", required: true, description: "Month index, 1 = Jan 2024." },
      { name: "reserve_category", type: "string", required: true, description: "GTN reserve category." },
      { name: "forecast_dollars", type: "number", required: true, description: "Forecasted reserve for the category this month ($)." },
    ],
  },
  business_events: {
    key: "business_events",
    filename: "business_events.csv",
    title: "Business Events",
    grain: "one row per business event",
    description: "Real-world causes of reserve variances (contract amendments, statutory recalcs, program redesigns). Provides audit-grade evidence and rate-change rationale.",
    schema: businessEventRowSchema,
    columns: [
      { name: "event_id", type: "string", required: true, description: "Stable event id (e.g. BE-2025-CARD-001)." },
      { name: "event_type", type: "string", required: true, description: "Event category label." },
      { name: "event_month", type: "integer", required: true, description: "Month index the event takes effect, 1 = Jan 2024." },
      { name: "event_date_label", type: "string", required: true, description: "Human-readable effective date." },
      { name: "product_code", type: "string", required: true, description: "FK → products.code." },
      { name: "reserve_category", type: "string", required: true, description: "Affected GTN reserve category." },
      { name: "source", type: "string", required: true, description: "Evidence source system (e.g. Contract Master, CMS Claim File)." },
      { name: "source_ref", type: "string", required: true, description: "Evidence reference id." },
      { name: "description", type: "string", required: false, description: "Narrative description of the event." },
      { name: "rate_drift_type", type: "enum", required: true, description: "Kind of rate drift.", enumValues: RATE_DRIFT_TYPES },
      { name: "rate_change_reason", type: "string", required: false, description: "One-line rate movement rationale (from→to + lever)." },
      { name: "tagged_by", type: "string", required: true, description: "Analyst who tagged the event." },
      { name: "tagged_at_label", type: "string", required: true, description: "Date the event was tagged." },
      { name: "confidence", type: "enum", required: true, description: "Confidence in the attribution.", enumValues: CONFIDENCE_LEVELS },
      { name: "is_methodology_change", type: "boolean", required: true, description: "Whether the event changes accrual methodology." },
      { name: "recurring", type: "boolean", required: true, description: "Whether the rate impact persists into future quarters." },
    ],
  },
};

export const DATA_FILE_KEYS = Object.keys(DATA_FILES) as DataFileKey[];

/** Validate an array of raw CSV rows for a given file. Returns parsed rows or
 *  a list of per-row errors (1-based row numbers, excluding the header). */
export function validateRows(
  key: DataFileKey,
  rawRows: Record<string, unknown>[],
): { ok: true; rows: unknown[] } | { ok: false; errors: RowError[] } {
  const spec = DATA_FILES[key];
  const errors: RowError[] = [];
  const rows: unknown[] = [];
  rawRows.forEach((raw, i) => {
    const result = spec.schema.safeParse(raw);
    if (result.success) {
      rows.push(result.data);
    } else {
      for (const issue of result.error.issues) {
        errors.push({
          row: i + 2, // +1 for 0-index, +1 for header line
          column: issue.path.join("."),
          message: issue.message,
        });
      }
    }
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, rows };
}

export interface RowError {
  row: number;
  column: string;
  message: string;
}
