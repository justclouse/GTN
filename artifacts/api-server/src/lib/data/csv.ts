import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

/**
 * Thin, dependency-isolated CSV helpers. The rest of the codebase goes through
 * these so the underlying library can be swapped without ripple.
 */

/** Parse CSV text into an array of string-keyed records (header row = keys). */
export function parseCsv(text: string): Record<string, string>[] {
  return parse(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
  }) as Record<string, string>[];
}

/** Serialize rows to CSV text with an explicit, stable column order. */
export function stringifyCsv(
  rows: Record<string, unknown>[],
  columns: string[],
): string {
  return stringify(rows, { header: true, columns });
}
