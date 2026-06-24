---
name: Standalone esbuild+node scripts in api-server
description: Gotchas when running a one-off bundled node script that transitively imports @workspace/db (pg) and the pino logger.
---

# Running standalone scripts via esbuild + node (api-server)

The repo's convention for run-from-data scripts is `esbuild --bundle --platform=node`
then `node <out>` (see the `generate-data` / `acceptance` npm scripts). When the
script's import graph reaches `@workspace/db` or the pino `logger`, three things
bite, and it took several iterations to get a clean exit:

1. **ESM bundling breaks on `pg`.** Bundling to `--format=esm` produces
   `Error: Dynamic require of "events" is not supported` at runtime (pg is CJS).
   **Fix:** bundle as `--format=cjs` (outfile `.cjs`).

2. **`@workspace/db` throws on import if `DATABASE_URL` is unset.** The module
   constructs a pg `Pool` at import time (it does NOT connect until a query). So
   merely importing pure functions from a module that also imports `db` (e.g.
   `ingest.ts` → `validateDatasets`/`computeTables`) needs the env var present.
   **Fix:** pass a throwaway fallback in the npm script
   (`DATABASE_URL="${DATABASE_URL:-postgres://x/none}"`); no connection is made.

3. **pino-pretty spawns a worker thread that crashes the bundle at exit.** The
   `logger` enables the `pino-pretty` transport only when `NODE_ENV !== "production"`;
   bundled, its worker can't resolve `dist/lib/worker.js`, so the process throws
   *after* main() finishes (non-zero exit even though the work succeeded).
   **Fix:** run with `NODE_ENV=production` so no transport/worker is created.

**Why:** these are bundling/runtime artifacts of pulling server deps into a
standalone script, not real failures. Cleaner long-term alternative: split the pure
compute/validate helpers into a module with no `db`/`logger` import so scripts/tests
import only pure code. The decomposition rule was split this way into
`decompositionCore.ts` for exactly this reason.
