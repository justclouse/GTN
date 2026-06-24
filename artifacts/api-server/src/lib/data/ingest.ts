import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { db } from "@workspace/db";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
  alertsTable,
  businessEventsTable,
  type InsertProduct,
  type InsertMonthlyData,
  type InsertReserveData,
  type InsertChannelData,
  type InsertAlert,
  type InsertBusinessEvent,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../logger";
import { parseCsv } from "./csv";
import {
  DATA_FILES,
  DATA_FILE_KEYS,
  validateRows,
  type DataFileKey,
  type RowError,
  type ProductRow,
  type SalesRow,
  type ChannelSalesRow,
  type ReserveActualRow,
  type ReserveForecastRow,
  type BusinessEventRow,
} from "./contract";

/**
 * Ingestion engine.
 * ------------------------------------------------------------------
 * Reads the six canonical input datasets (see contract.ts), validates them,
 * and DERIVES every table the application reads (monthly_data, channel_data,
 * reserve_data, alerts, business_events). Nothing downstream knows or cares
 * whether the inputs came from authored CSVs or a customer ontology — this is
 * the one place the source data is interpreted.
 *
 * Crucially: reserve RATES are never an input. Each rate is derived here as
 * dollars / gross, so "forecast" has exactly one value per product×category×
 * month and the historical 14.0/15.9/13.6 contradiction cannot recur.
 */

const MONTHS_START = new Date(2024, 0, 1); // month 1 = Jan 2024

function getMonthLabel(month: number): string {
  const date = new Date(MONTHS_START);
  date.setMonth(date.getMonth() + month - 1);
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

const ALERT_MIN_DOLLARS = 1_000_000;
const ALERT_MIN_PCT = 5;

// ──────────────────────────────────────────────────────────────────────────
// Validated datasets — the typed payload the rest of the engine consumes.
// ──────────────────────────────────────────────────────────────────────────
export interface Datasets {
  products: ProductRow[];
  sales: SalesRow[];
  channel_sales: ChannelSalesRow[];
  reserve_actuals: ReserveActualRow[];
  reserve_forecast: ReserveForecastRow[];
  business_events: BusinessEventRow[];
}

export type RawDatasets = Record<DataFileKey, Record<string, string>[]>;

export interface ValidationFailure {
  ok: false;
  errorsByFile: Partial<Record<DataFileKey, RowError[]>>;
}
export interface ValidationSuccess {
  ok: true;
  datasets: Datasets;
}

/** Cross-file referential + uniqueness integrity. Row-level Zod validation
 *  cannot catch these — a dataset where every row is individually well-formed
 *  can still be internally inconsistent (orphan FKs, duplicate grain keys,
 *  reserves with no matching gross), which silently distorts derived rates.
 *  Errors are attributed to the offending file with a 1-based row number that
 *  matches the CSV (header = row 1). */
function validateIntegrity(d: Datasets): Partial<Record<DataFileKey, RowError[]>> {
  const errorsByFile: Partial<Record<DataFileKey, RowError[]>> = {};
  const push = (file: DataFileKey, row: number, column: string, message: string) => {
    (errorsByFile[file] ??= []).push({ row, column, message });
  };

  const productCodes = new Set(d.products.map((p) => p.code));
  // Gross-sales grain keys (product|month) — the denominator for every rate.
  const salesKeys = new Set(d.sales.map((s) => `${s.product_code}|${s.month}`));

  // products.code must be unique.
  const seenCodes = new Set<string>();
  d.products.forEach((p, i) => {
    if (seenCodes.has(p.code)) push("products", i + 2, "code", `Duplicate product code "${p.code}"`);
    seenCodes.add(p.code);
  });

  // FK + uniqueness for the (product, month)-grained files.
  const checkPm = (
    file: "sales",
    rows: { product_code: string; month: number }[],
  ) => {
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      const row = i + 2;
      if (!productCodes.has(r.product_code)) push(file, row, "product_code", `Unknown product "${r.product_code}" (not in products.csv)`);
      const k = `${r.product_code}|${r.month}`;
      if (seen.has(k)) push(file, row, "month", `Duplicate ${r.product_code} month ${r.month}`);
      seen.add(k);
    });
  };
  checkPm("sales", d.sales);

  // (product, month, category)-grained files: FK to product, gross must exist, unique grain.
  const checkPmc = (
    file: "channel_sales" | "reserve_actuals" | "reserve_forecast",
    rows: { product_code: string; month: number; reserve_category?: string; channel?: string }[],
    grainCol: string,
  ) => {
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      const row = i + 2;
      if (!productCodes.has(r.product_code)) push(file, row, "product_code", `Unknown product "${r.product_code}" (not in products.csv)`);
      if (!salesKeys.has(`${r.product_code}|${r.month}`)) push(file, row, "month", `No gross sales row for ${r.product_code} month ${r.month} — rate denominator missing`);
      const grain = r.reserve_category ?? r.channel ?? "";
      const k = `${r.product_code}|${r.month}|${grain}`;
      if (seen.has(k)) push(file, row, grainCol, `Duplicate ${r.product_code} month ${r.month} ${grain}`);
      seen.add(k);
    });
  };
  checkPmc("channel_sales", d.channel_sales, "channel");
  checkPmc("reserve_actuals", d.reserve_actuals, "reserve_category");
  checkPmc("reserve_forecast", d.reserve_forecast, "reserve_category");

  // Actual ↔ forecast grain parity. The variance/rate engine joins each
  // reserve_actuals row to its forecast by product|month|category; a missing
  // forecast row would otherwise fall back to 0 and silently report the full
  // accrual as variance. Every actual must have a forecast and vice versa.
  const actualGrains = new Map<string, number>(); // key -> CSV row
  d.reserve_actuals.forEach((a, i) => {
    actualGrains.set(`${a.product_code}|${a.month}|${a.reserve_category}`, i + 2);
  });
  const forecastGrains = new Map<string, number>();
  d.reserve_forecast.forEach((f, i) => {
    forecastGrains.set(`${f.product_code}|${f.month}|${f.reserve_category}`, i + 2);
  });
  for (const [key, row] of actualGrains) {
    if (!forecastGrains.has(key)) {
      const [p, m, c] = key.split("|");
      push("reserve_forecast", row, "reserve_category", `No forecast row for ${p} month ${m} ${c} — every reserve_actuals grain must have a matching reserve_forecast row`);
    }
  }
  for (const [key, row] of forecastGrains) {
    if (!actualGrains.has(key)) {
      const [p, m, c] = key.split("|");
      push("reserve_actuals", row, "reserve_category", `No actuals row for ${p} month ${m} ${c} — every reserve_forecast grain must have a matching reserve_actuals row`);
    }
  }

  // business_events FK.
  d.business_events.forEach((e, i) => {
    if (!productCodes.has(e.product_code)) push("business_events", i + 2, "product_code", `Unknown product "${e.product_code}" (not in products.csv)`);
  });

  return errorsByFile;
}

/** Validate every file's raw rows against the contract, then cross-file
 *  referential/uniqueness integrity. */
export function validateDatasets(raw: RawDatasets): ValidationSuccess | ValidationFailure {
  const errorsByFile: Partial<Record<DataFileKey, RowError[]>> = {};
  const out: Partial<Datasets> = {};
  for (const key of DATA_FILE_KEYS) {
    const rows = raw[key] ?? [];
    const result = validateRows(key, rows);
    if (result.ok) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (out as any)[key] = result.rows;
    } else {
      errorsByFile[key] = result.errors;
    }
  }
  // Row-level errors short-circuit — integrity checks assume well-typed rows.
  if (Object.keys(errorsByFile).length > 0) return { ok: false, errorsByFile };

  const integrity = validateIntegrity(out as Datasets);
  if (Object.keys(integrity).length > 0) return { ok: false, errorsByFile: integrity };

  return { ok: true, datasets: out as Datasets };
}

// ──────────────────────────────────────────────────────────────────────────
// Reading from the on-disk data directory (the committed mock dataset).
// ──────────────────────────────────────────────────────────────────────────

/** Resolve the data directory. Override with DATA_DIR; otherwise look next to
 *  the running package (cwd/data) then a couple of build-relative fallbacks. */
export function resolveDataDir(): string {
  const candidates = [
    process.env.DATA_DIR,
    path.resolve(process.cwd(), "data"),
    path.resolve(process.cwd(), "artifacts/api-server/data"),
  ].filter((c): c is string => Boolean(c));
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "products.csv"))) return dir;
  }
  // Default to cwd/data even if missing so the error names a real path.
  return path.resolve(process.cwd(), "data");
}

/** Read + parse all six CSV files from a directory into raw string rows. */
export function readDataDir(dir = resolveDataDir()): RawDatasets {
  const raw = {} as RawDatasets;
  for (const key of DATA_FILE_KEYS) {
    const file = path.join(dir, DATA_FILES[key].filename);
    if (!existsSync(file)) {
      throw new Error(`Missing input file: ${file}`);
    }
    raw[key] = parseCsv(readFileSync(file, "utf8"));
  }
  return raw;
}

// ──────────────────────────────────────────────────────────────────────────
// Pure computation: datasets → DB-shaped rows.
// ──────────────────────────────────────────────────────────────────────────

export interface ComputedTables {
  products: InsertProduct[];
  monthlyData: InsertMonthlyData[];
  channelData: InsertChannelData[];
  reserveData: InsertReserveData[];
  // Alerts without a DB id; ids are assigned at load time.
  alerts: InsertAlert[];
  // Business events without linkedAlertIds (resolved at load time).
  businessEvents: Omit<InsertBusinessEvent, "linkedAlertIds">[];
}

/** Pick the business event (if any) that explains an alert. Prefers the latest
 *  event at/within the alert month that is either exactly this month or a
 *  recurring/structural event that persists forward. */
function explainingEvent(
  events: BusinessEventRow[],
  productCode: string,
  reserveCategory: string,
  month: number,
): BusinessEventRow | undefined {
  return events
    .filter(
      (e) =>
        e.product_code === productCode &&
        e.reserve_category === reserveCategory &&
        e.event_month <= month &&
        (e.recurring || e.event_month === month),
    )
    .sort((a, b) => b.event_month - a.event_month)[0];
}

export function computeTables(datasets: Datasets): ComputedTables {
  const { products, sales, channel_sales, reserve_actuals, reserve_forecast, business_events } = datasets;

  const products$: InsertProduct[] = products.map((p) => ({
    code: p.code,
    name: p.name,
    therapeuticArea: p.therapeutic_area,
    annualCostPerPatient: p.annual_cost_per_patient,
    primaryChannels: p.primary_channels,
  }));

  // gross dollars per product|month — the single denominator for every rate.
  const grossByPM = new Map<string, number>();
  for (const s of sales) grossByPM.set(`${s.product_code}|${s.month}`, s.gross_sales_dollars);

  // forecast dollars per product|month|category.
  const forecastByPMC = new Map<string, number>();
  for (const f of reserve_forecast) {
    forecastByPMC.set(`${f.product_code}|${f.month}|${f.reserve_category}`, f.forecast_dollars);
  }

  // ── reserve_data (rates derived from dollars) ──────────────────────────
  const reserveData: InsertReserveData[] = [];
  const totalReserveByPM = new Map<string, number>();
  for (const a of reserve_actuals) {
    const gross = grossByPM.get(`${a.product_code}|${a.month}`) ?? 0;
    const forecast = forecastByPMC.get(`${a.product_code}|${a.month}|${a.reserve_category}`) ?? 0;
    const accrued = a.accrued_dollars;
    const variance = accrued - forecast;
    reserveData.push({
      productCode: a.product_code,
      reserveCategory: a.reserve_category,
      month: a.month,
      accruedReserveDollars: accrued,
      actualPaidDollars: a.actual_paid_dollars,
      reserveRatePct: gross > 0 ? (accrued / gross) * 100 : 0,
      forecastReserveDollars: forecast,
      varianceDollars: variance,
      variancePct: forecast > 0 ? (variance / forecast) * 100 : 0,
    });
    const pmKey = `${a.product_code}|${a.month}`;
    totalReserveByPM.set(pmKey, (totalReserveByPM.get(pmKey) ?? 0) + accrued);
  }

  // ── monthly_data (gross/net rollup) ────────────────────────────────────
  const monthlyData: InsertMonthlyData[] = sales.map((s) => {
    const totalReserve = totalReserveByPM.get(`${s.product_code}|${s.month}`) ?? 0;
    const net = s.gross_sales_dollars - totalReserve;
    return {
      productCode: s.product_code,
      month: s.month,
      grossSalesUnits: s.gross_sales_units,
      grossSalesDollars: s.gross_sales_dollars,
      wac: s.wac,
      totalReserveDollars: totalReserve,
      netSalesDollars: net,
      gtnPct: s.gross_sales_dollars > 0 ? (totalReserve / s.gross_sales_dollars) * 100 : 0,
    };
  });

  // ── channel_data (mix derived against month gross) ─────────────────────
  const channelData: InsertChannelData[] = channel_sales.map((c) => {
    const gross = grossByPM.get(`${c.product_code}|${c.month}`) ?? 0;
    return {
      productCode: c.product_code,
      channel: c.channel,
      month: c.month,
      units: c.units,
      dollars: c.dollars,
      channelMixPct: gross > 0 ? (c.dollars / gross) * 100 : 0,
    };
  });

  // ── alerts (rule: |variance| > $1M AND |variance%| > 5%) ───────────────
  const productName = new Map(products.map((p) => [p.code, p.name]));
  const alerts: InsertAlert[] = [];
  for (const rd of reserveData) {
    if (Math.abs(rd.varianceDollars) <= ALERT_MIN_DOLLARS) continue;
    if (Math.abs(rd.variancePct) <= ALERT_MIN_PCT) continue;
    const absVar = Math.abs(rd.varianceDollars);
    const severity = absVar >= 10_000_000 ? "critical" : absVar >= 5_000_000 ? "high" : "medium";
    const detectedAt = new Date(MONTHS_START);
    detectedAt.setMonth(detectedAt.getMonth() + rd.month - 1);
    const event = explainingEvent(business_events, rd.productCode, rd.reserveCategory, rd.month);
    alerts.push({
      productCode: rd.productCode,
      productName: productName.get(rd.productCode) ?? rd.productCode,
      reserveCategory: rd.reserveCategory,
      month: rd.month,
      monthLabel: getMonthLabel(rd.month),
      varianceDollars: rd.varianceDollars,
      variancePct: rd.variancePct,
      severity,
      status: "new",
      eventType: event?.event_type ?? null,
      eventDescription: event?.description ?? null,
      rateChangeReason: event?.rate_change_reason ?? null,
      rateDriftType: event?.rate_drift_type ?? null,
    });
  }

  // ── business_events (linkedAlertIds resolved at load) ──────────────────
  const businessEvents: Omit<InsertBusinessEvent, "linkedAlertIds">[] = business_events.map((e) => ({
    eventId: e.event_id,
    eventType: e.event_type,
    eventMonth: e.event_month,
    eventDateLabel: e.event_date_label,
    productCode: e.product_code,
    reserveCategory: e.reserve_category,
    source: e.source,
    sourceRef: e.source_ref,
    description: e.description,
    taggedBy: e.tagged_by,
    taggedAtLabel: e.tagged_at_label,
    confidence: e.confidence,
    isMethodologyChange: e.is_methodology_change,
    recurring: e.recurring,
  }));

  return { products: products$, monthlyData, channelData, reserveData, alerts, businessEvents };
}

// ──────────────────────────────────────────────────────────────────────────
// Loading: replace the core (computed) tables in one transaction.
// ──────────────────────────────────────────────────────────────────────────

/** Replace all computed core tables from a set of datasets. Overlay tables
 *  (decisions, reviews, outcomes, recommendations) are NOT touched here. */
export async function loadComputedTables(computed: ComputedTables): Promise<{ alertCount: number; eventCount: number }> {
  await db.transaction(async (tx) => {
    await tx.delete(alertsTable);
    await tx.delete(reserveDataTable);
    await tx.delete(channelDataTable);
    await tx.delete(monthlyDataTable);
    await tx.delete(businessEventsTable);
    await tx.delete(productsTable);

    await tx.insert(productsTable).values(computed.products);
    if (computed.monthlyData.length) await tx.insert(monthlyDataTable).values(computed.monthlyData);
    if (computed.channelData.length) await tx.insert(channelDataTable).values(computed.channelData);
    if (computed.reserveData.length) await tx.insert(reserveDataTable).values(computed.reserveData);
    if (computed.alerts.length) await tx.insert(alertsTable).values(computed.alerts);

    // Resolve linkedAlertIds now that alerts have serial ids. An event links
    // every alert it explains under the same persistence rule used for alert
    // enrichment: the exact event month, plus any later month when the event
    // is recurring/structural (so the sustained flagship links M22-24).
    const insertedAlerts = await tx
      .select({
        id: alertsTable.id,
        productCode: alertsTable.productCode,
        reserveCategory: alertsTable.reserveCategory,
        month: alertsTable.month,
      })
      .from(alertsTable);
    const eventRows: InsertBusinessEvent[] = computed.businessEvents.map((e) => {
      const linkedIds = insertedAlerts
        .filter(
          (a) =>
            a.productCode === e.productCode &&
            a.reserveCategory === e.reserveCategory &&
            a.month >= e.eventMonth &&
            (e.recurring || a.month === e.eventMonth),
        )
        .map((a) => a.id);
      return { ...e, linkedAlertIds: linkedIds.join(",") };
    });
    await tx.insert(businessEventsTable).values(eventRows);
  });
  return { alertCount: computed.alerts.length, eventCount: computed.businessEvents.length };
}

/** End-to-end: read the on-disk dataset, validate, compute, and load. */
export async function ingestFromDataDir(dir = resolveDataDir()): Promise<{ alertCount: number; eventCount: number }> {
  const raw = readDataDir(dir);
  const validation = validateDatasets(raw);
  if (!validation.ok) {
    const summary = Object.entries(validation.errorsByFile)
      .map(([file, errs]) => `${file}: ${errs?.length} error(s)`)
      .join("; ");
    throw new Error(`Input data failed validation — ${summary}`);
  }
  logger.info({ dir }, "Ingesting GTN source data from disk");
  const computed = computeTables(validation.datasets);
  return loadComputedTables(computed);
}
