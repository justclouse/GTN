import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { stringifyCsv } from "../lib/data/csv";
import { generateAllData, FILE_COLUMNS } from "../lib/data/generate";
import { DATA_FILES, DATA_FILE_KEYS } from "../lib/data/contract";

/**
 * Dev tool: regenerate the canonical mock CSV input files into `data/`.
 * Run with: pnpm --filter @workspace/api-server run generate-data
 * (pnpm sets cwd to the package root, so `data/` lands in api-server/data.)
 */
const dataDir = path.resolve(process.cwd(), "data");
mkdirSync(dataDir, { recursive: true });

const data = generateAllData();

for (const key of DATA_FILE_KEYS) {
  const rows = data[key] as Record<string, unknown>[];
  const csv = stringifyCsv(rows, FILE_COLUMNS[key]);
  const file = path.join(dataDir, DATA_FILES[key].filename);
  writeFileSync(file, csv, "utf8");
  // eslint-disable-next-line no-console
  console.log(`wrote ${DATA_FILES[key].filename} (${rows.length} rows)`);
}
