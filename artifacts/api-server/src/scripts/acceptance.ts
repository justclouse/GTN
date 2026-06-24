/**
 * Handoff acceptance test — the executable acceptance criterion for the
 * downstream ontology binding (see docs/handoff/).
 *
 * It ingests the committed CSV contract through the REAL pure pipeline
 * (parseCsv → validateDatasets → computeTables) and asserts the invariants a
 * faithful reproduction MUST preserve. It does NOT touch the database; it only
 * exercises the deterministic engine math. Run:
 *
 *   pnpm --filter @workspace/api-server run acceptance
 *
 * Exits non-zero on the first violated invariant (CI-friendly).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { parseCsv } from "../lib/data/csv";
import { DATA_FILES, DATA_FILE_KEYS, type DataFileKey } from "../lib/data/contract";
import { validateDatasets, computeTables, type RawDatasets } from "../lib/data/ingest";
import { decomposeFromVariance } from "../lib/decompositionCore";

// Materiality rule — MUST match the alert rule in ingest.ts computeTables().
const MATERIAL_DOLLARS = 1_000_000;
const MATERIAL_PCT = 5;
// Reconciliation tolerance ($). The engine reconciles to the cent.
const TOL = 0.01;

function resolveDataDir(): string {
  const candidates = [
    process.env.DATA_DIR,
    path.resolve(process.cwd(), "data"),
    path.resolve(process.cwd(), "artifacts/api-server/data"),
  ].filter((d): d is string => Boolean(d));
  for (const dir of candidates) {
    try {
      readFileSync(path.join(dir, "products.csv"));
      return dir;
    } catch {
      // keep looking
    }
  }
  throw new Error("Could not locate the data directory (no products.csv found).");
}

function main(): void {
  const dir = resolveDataDir();

  // ── Read the six-file contract from disk ───────────────────────────────
  const raw = {} as RawDatasets;
  for (const key of DATA_FILE_KEYS as DataFileKey[]) {
    const text = readFileSync(path.join(dir, DATA_FILES[key].filename), "utf8");
    raw[key] = parseCsv(text);
  }

  // ── INVARIANT 1: the contract validates (row schemas + cross-file
  //    integrity: FK joins, grain parity between actuals and forecast). ────
  const validation = validateDatasets(raw);
  assert.ok(
    validation.ok,
    `Contract validation failed: ${
      validation.ok ? "" : JSON.stringify(validation.errorsByFile, null, 2)
    }`,
  );

  const computed = computeTables(validation.datasets);

  let materialRows = 0;
  let tieOuts = 0;

  for (const rd of computed.reserveData) {
    // ── INVARIANT 2: variance is computed once, from inputs:
    //    varianceDollars = accrued − forecast (single source of truth). ────
    const expectedVariance = rd.accruedReserveDollars - rd.forecastReserveDollars;
    assert.ok(
      Math.abs(rd.varianceDollars - expectedVariance) <= TOL,
      `variance != accrued − forecast for ${rd.productCode}/${rd.reserveCategory}/m${rd.month}`,
    );

    const material =
      Math.abs(rd.varianceDollars) > MATERIAL_DOLLARS &&
      Math.abs(rd.variancePct) > MATERIAL_PCT;
    if (!material) continue;
    materialRows++;

    const d = decomposeFromVariance(rd.varianceDollars);

    // ── INVARIANT 3a: the decomposition effects sum to total variance. ────
    const sum =
      d.volumeEffect + d.priceEffect + d.channelMixEffect + d.rateEffect + d.timingEffect;
    assert.ok(
      Math.abs(sum - d.totalVariance) <= TOL,
      `decomposition effects do not sum to total for ${rd.productCode}/${rd.reserveCategory}/m${rd.month} (sum ${sum} vs ${d.totalVariance})`,
    );
    assert.ok(
      Math.abs(d.totalVariance - rd.varianceDollars) <= TOL,
      `decomposition total != reserve variance for ${rd.productCode}/${rd.reserveCategory}/m${rd.month}`,
    );

    // ── INVARIANT 3b: the driver named in the narrative (reserve rate /
    //    assumption gap) equals the largest computed effect. ──────────────
    const effects: ReadonlyArray<readonly [string, number]> = [
      ["volume", d.volumeEffect],
      ["price", d.priceEffect],
      ["channel mix", d.channelMixEffect],
      ["reserve rate", d.rateEffect],
      ["timing", d.timingEffect],
    ];
    const largest = effects.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a));
    assert.equal(
      largest[0],
      "reserve rate",
      `named driver (reserve rate) is not the largest effect for ${rd.productCode}/${rd.reserveCategory}/m${rd.month} (largest=${largest[0]})`,
    );
    tieOuts++;
  }

  // ── INVARIANT 4: rule parity — one alert per material reserve row. ──────
  assert.equal(
    computed.alerts.length,
    materialRows,
    `alert count (${computed.alerts.length}) != material variance rows (${materialRows})`,
  );

  // ── INVARIANT 5: monthly rollup reconciles — net = gross − Σ reserves,
  //    and gtn% = Σ reserves / gross. ──────────────────────────────────────
  for (const m of computed.monthlyData) {
    assert.ok(
      Math.abs(m.netSalesDollars - (m.grossSalesDollars - m.totalReserveDollars)) <= TOL,
      `net != gross − reserves for ${m.productCode}/m${m.month}`,
    );
    const expectedGtn =
      m.grossSalesDollars > 0 ? (m.totalReserveDollars / m.grossSalesDollars) * 100 : 0;
    assert.ok(
      Math.abs(m.gtnPct - expectedGtn) <= 1e-6,
      `gtn% mismatch for ${m.productCode}/m${m.month}`,
    );
  }

  console.log(
    `ACCEPTANCE PASS — ${computed.reserveData.length} reserve rows; ` +
      `${materialRows} material variances; ${tieOuts} decomposition tie-outs; ` +
      `${computed.monthlyData.length} monthly reconciliations; ` +
      `${computed.alerts.length} alerts.`,
  );
}

main();
