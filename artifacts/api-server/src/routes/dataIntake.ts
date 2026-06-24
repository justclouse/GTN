import { Router, type IRouter } from "express";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "@workspace/db";
import {
  productsTable,
  monthlyDataTable,
  reserveDataTable,
  channelDataTable,
  alertsTable,
  businessEventsTable,
  ingestionRunsTable,
  type InsertIngestionRun,
} from "@workspace/db";
import { desc, sql } from "drizzle-orm";
import {
  DATA_FILES,
  DATA_FILE_KEYS,
  validateRows,
  type DataFileKey,
  type RowError,
} from "../lib/data/contract";
import {
  resolveDataDir,
  readDataDir,
  validateDatasets,
  computeTables,
  loadComputedTables,
  type RawDatasets,
} from "../lib/data/ingest";
import { parseCsv, stringifyCsv } from "../lib/data/csv";

const router: IRouter = Router();

function isDataFileKey(v: string): v is DataFileKey {
  return (DATA_FILE_KEYS as string[]).includes(v);
}

// Serialize the contract specs into the API-facing shape (drops the Zod schema).
function contractPayload() {
  return DATA_FILE_KEYS.map((key) => {
    const spec = DATA_FILES[key];
    return {
      key: spec.key,
      filename: spec.filename,
      title: spec.title,
      grain: spec.grain,
      description: spec.description,
      columns: spec.columns.map((c) => ({
        name: c.name,
        type: c.type,
        required: c.required,
        description: c.description,
        ...(c.enumValues ? { enumValues: [...c.enumValues] } : {}),
      })),
    };
  });
}

// ──────────────────────────────────────────────────────────────────────────
// GET /data-intake/status — contract + current table counts + recent runs
// ──────────────────────────────────────────────────────────────────────────
router.get("/data-intake/status", async (_req, res) => {
  const countOf = async (table: typeof productsTable | typeof monthlyDataTable | typeof reserveDataTable | typeof channelDataTable | typeof alertsTable | typeof businessEventsTable) => {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
    return row?.n ?? 0;
  };

  const [products, monthlyData, reserveData, channelData, alerts, businessEvents] = await Promise.all([
    countOf(productsTable),
    countOf(monthlyDataTable),
    countOf(reserveDataTable),
    countOf(channelDataTable),
    countOf(alertsTable),
    countOf(businessEventsTable),
  ]);

  const recentRuns = await db
    .select()
    .from(ingestionRunsTable)
    .orderBy(desc(ingestionRunsTable.ranAt))
    .limit(10);

  res.json({
    contract: contractPayload(),
    counts: { products, monthlyData, reserveData, channelData, alerts, businessEvents },
    lastRun: recentRuns[0] ?? null,
    recentRuns,
  });
});

// ──────────────────────────────────────────────────────────────────────────
// GET /data-intake/template/:file — current CSV for one file (as a template)
// ──────────────────────────────────────────────────────────────────────────
router.get("/data-intake/template/:file", (req, res) => {
  const file = req.params.file;
  if (!isDataFileKey(file)) {
    res.status(400).json({ error: `Unknown file '${file}'` });
    return;
  }
  const spec = DATA_FILES[file];
  let content: string;
  let rowCount: number;
  try {
    const raw = readDataDir();
    const rows = raw[file];
    const columns = spec.columns.map((c) => c.name);
    content = stringifyCsv(rows, columns);
    rowCount = rows.length;
  } catch {
    // No dataset on disk — return a header-only template.
    content = `${spec.columns.map((c) => c.name).join(",")}\n`;
    rowCount = 0;
  }
  res.json({ file, filename: spec.filename, content, rowCount });
});

// ──────────────────────────────────────────────────────────────────────────
// POST /data-intake/validate — validate one uploaded CSV (no write)
// ──────────────────────────────────────────────────────────────────────────
router.post("/data-intake/validate", (req, res) => {
  const body = req.body as { file?: string; content?: string };
  if (!body || typeof body.file !== "string" || !isDataFileKey(body.file) || typeof body.content !== "string") {
    res.status(400).json({ error: "Body must be { file: <valid key>, content: <csv string> }" });
    return;
  }
  const file = body.file;
  let rawRows: Record<string, string>[];
  try {
    rawRows = parseCsv(body.content);
  } catch (err) {
    res.status(200).json({
      ok: false,
      file,
      rowCount: 0,
      errors: [{ row: 0, column: "", message: `CSV parse error: ${(err as Error).message}` }],
    });
    return;
  }
  const result = validateRows(file, rawRows);
  if (result.ok) {
    res.json({ ok: true, file, rowCount: result.rows.length, errors: [] });
  } else {
    res.json({ ok: false, file, rowCount: rawRows.length, errors: result.errors });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// POST /data-intake/ingest — validate, replace dataset, recompute everything
// ──────────────────────────────────────────────────────────────────────────
router.post("/data-intake/ingest", async (req, res) => {
  const body = req.body as { files?: Partial<Record<DataFileKey, string>>; ranBy?: string };
  if (!body || typeof body.files !== "object" || body.files === null) {
    res.status(400).json({ ok: false, run: null, errorsByFile: [], message: "Body must be { files: {...}, ranBy? }" });
    return;
  }

  // Merge uploaded files over the current on-disk dataset so an operator can
  // replace one file without re-uploading all six.
  let current: RawDatasets;
  try {
    current = readDataDir();
  } catch {
    current = {} as RawDatasets;
  }

  const raw = {} as RawDatasets;
  const parseErrors: { file: DataFileKey; errors: RowError[] }[] = [];
  for (const key of DATA_FILE_KEYS) {
    const uploaded = body.files[key];
    if (typeof uploaded === "string") {
      try {
        raw[key] = parseCsv(uploaded);
      } catch (err) {
        raw[key] = [];
        parseErrors.push({ file: key, errors: [{ row: 0, column: "", message: `CSV parse error: ${(err as Error).message}` }] });
      }
    } else {
      raw[key] = current[key] ?? [];
    }
  }

  if (parseErrors.length > 0) {
    res.status(400).json({ ok: false, run: null, errorsByFile: parseErrors, message: "One or more files could not be parsed." });
    return;
  }

  const validation = validateDatasets(raw);
  if (!validation.ok) {
    const errorsByFile = Object.entries(validation.errorsByFile).map(([file, errors]) => ({
      file: file as DataFileKey,
      errors: errors ?? [],
    }));
    res.status(400).json({
      ok: false,
      run: null,
      errorsByFile,
      message: "Validation failed — dataset was not changed.",
    });
    return;
  }

  // Persist the merged dataset to disk so the new state survives restarts and
  // re-seeds use it as the baseline.
  const dir = resolveDataDir();
  for (const key of DATA_FILE_KEYS) {
    const uploaded = body.files[key];
    if (typeof uploaded !== "string") continue;
    const columns = DATA_FILES[key].columns.map((c) => c.name);
    const csv = stringifyCsv(raw[key], columns);
    writeFileSync(path.join(dir, DATA_FILES[key].filename), csv);
  }

  const computed = computeTables(validation.datasets);
  const { alertCount, eventCount } = await loadComputedTables(computed);

  const runValues: InsertIngestionRun = {
    source: "upload",
    status: "SUCCESS",
    productCount: computed.products.length,
    monthlyRowCount: computed.monthlyData.length,
    reserveRowCount: computed.reserveData.length,
    channelRowCount: computed.channelData.length,
    alertCount,
    eventCount,
    note: "Ingested via Data Intake page",
    ranBy: typeof body.ranBy === "string" && body.ranBy.trim() ? body.ranBy.trim() : null,
  };
  const [run] = await db.insert(ingestionRunsTable).values(runValues).returning();

  req.log.info({ alertCount, eventCount }, "Data Intake ingest complete");
  res.json({ ok: true, run, errorsByFile: [], message: "Ingestion complete — all derived tables recomputed." });
});

export default router;
