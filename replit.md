# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## GTN Reserves AI Co-Pilot (Demo)

Pharma finance gross-to-net reserves monitoring tool. 4 fake drugs (ONCS, CARD, NEUR, IMMU). 24 months of synthetic data (~$10B TTM gross sales). Ages 1-month variances against forecast and surfaces material alerts (>$1M and >5% threshold).

### Pages (artifacts/gtn-copilot)
- `/` — Dashboard (period-selectable KPIs, quarterly heatmap, trend chart, decisions timeline). Top KPI strip has a 1M/1Q/2Q/3Q/1Y selector that drives ONLY 6 cards: Gross Sales, Net Sales (Actual) vs forecast, Reserves (Actual) with forecast context, Reserve $ Variance, GTN % (Actual) with forecast context, Net Price Drift (bps). Backed by GET /api/gtn/period-kpis?months=N (N ∈ {1,3,6,9,12}); strict 400 on invalid input. Heatmap/trend/timeline are independent of the selector.
- `/alerts` — Alerts feed list
- `/alerts/:id` — Variance detail with decomposition + recommendation card + AI narrative
- `/scenario` — Scenario planner (price/volume/rebate impact modeling) with AI commentary
- `/quarterly-review` — Portfolio-level quarterly reserve decision (current quarter live, prior quarters historical/approved)
- `/about` — About / Help

### Quarterly Review Module
- Aggregates all material alerts within a quarter into a single net action (INCREASE/RELEASE/NO_CHANGE) with rationale.
- Page sections (no duplicates): hero net-action card with Top Portfolio Drivers pills, 4 KPI strip (Gross Sales / Reserves Forecast / Reserves Actual / Net Sales Actual), `By Product` table, `By Reserve Category` table, `Material Alerts` table, Decision card (with disabled `Generate Memo Draft` placeholder + Approve), and audit log.
- Drill-in: rows in `By Product` and `By Reserve Category`, plus the Top Portfolio Drivers pills, all open a side `Sheet` (`DrillInSheet`) — every aggregate number on the page traces to its underlying line items. Rows in `Material Alerts` and contributions in the driver sheet navigate to `/alerts/:id`. All clickable rows have `role="button"` + `tabIndex=0` + Enter/Space keyboard handlers; driver pills are native `<button>` elements with `aria-label`.
- **Rate-change explanation**: alerts carry `rateChangeReason` (product-specific 1-line text — names PBM/HRSA/FDA/program lever and from→to rate movement) plus `rateDriftType` (closed enum: STATUTORY | CONTRACT | PROGRAM | METHODOLOGY | MIX | UTILIZATION). Both are surfaced on the Reserve rate change driver drill-in (with a colored type chip + product-prefixed caption) and on the variance detail page Recommendation card. UI gates on the stable `QuarterDriver.key === "rateEffect"` field, never on the human label. Quarterly aggregation only attaches the reason+type to rate-driver contributions; other drivers carry null.
- Traceability layer: `QuarterDriver.contributions[]` (per-alert signed dollars that sum exactly to driver `dollars`), `QuarterProductBreakdown.monthRows[]` (month-by-month forecast/actual/variance summing exactly to product `netVarianceDollars`), and `QuarterCategoryBreakdown.productRows[]` (per-product forecast/actual/variance summing exactly to category `netVarianceDollars`). All three reconcile to 2 decimal places.
- API contract: `QuarterlyReview` exposes `productBreakdown[]` (`QuarterProductBreakdown`), `categoryBreakdown[]` (`QuarterCategoryBreakdown`), and `alerts[]` (`QuarterAlertSummary`) — all action enums constrained to `INCREASE | RELEASE | NO_CHANGE`. Alerts are sorted by absolute variance descending so largest releases surface alongside largest accruals.
- Q4 2025 is the live current quarter (PENDING). Q2 2025 and Q3 2025 are pre-seeded as APPROVED for historical context.
- Backed by `reserveDecisionsTable` (lib/db/src/schema/gtn.ts). Approval persists via POST /api/quarterly-review/:quarter/approve.
- Routes: GET /api/quarterly-review/quarters, GET /api/quarterly-review/:quarter, POST /api/quarterly-review/:quarter/approve.
- Frontend uses Tanstack Query — approve mutation invalidates the quarters list to keep the audit log fresh.

### Audit Pack (/audit-pack/:quarter)
The audit pack is the VP/auditor-defensible export of an approved quarterly decision. It pulls every figure from the deterministic engine and offers an LLM-polished narrative on top. Available for approved quarters (Q2 + Q3 2025).

**Structure (in order):**
- **Decision Card** — 3-line hero (Action / Driver / Risk) shown above § 1.
- **§§ 1–4**: Document header, Executive Summary (with materiality, methodology consistency, decision confidence, **Scenario Framing** Base/Conservative/Aggressive ±20%, **Signal Lag** median months from event detection to GTN signal), Portfolio Position, Variance Decomposition.
- **§§ 5–9**: Material Alerts (each card now carries a **Forward Risk** badge — Structural / One-time / Volatile — and a **Signal Lag** chip when linked to a tagged business event), Written Rationale, Methodology, Approval Trail, Subsequent Events.
- **§ 10**: Forward-Looking Projection — per-driver Q+1 impact = currentDollars × structuralWeight, where structuralWeight is the dollar-weighted share of material variance whose linked event is recurring. Confidence: ≥70% structural → High, 30–70% → Medium, <30% → Low.
- **§ 11**: Evidence Index (last; serves as appendix).

**Materiality logic** — OR of three thresholds: $1M absolute, 5% of reserves, $5M single-event. Triggers are surfaced explicitly via `triggerReasons[]` array so the prose can honestly say "Triggers ... because total variance $X ≥ threshold; largest single event $Y ≥ threshold".

**Forward-looking risk classifier** (per material alert):
- *Structural* — linked event is recurring (rate impact persists into future quarters)
- *One-time* — linked event is non-recurring (true-up / discrete event)
- *Volatile* — no linked event (variance arrived without identifiable structural driver)
- Event lookup uses a 12-month window ending at quarter end — this catches **carry-forward events** detected in prior quarters that still drive current-quarter signals (auditor-relevant case).

**LLM polish guard** (in `validateLlmPreservation`):
- *Forward direction*: every signed dollar amount, percentage, product name, and category name in the deterministic draft must appear in the polished output with the **same sign** (1% tolerance on dollars, 0.05pp on percentages). Catches silent omission and sign flips.
- *Symmetric direction*: every polished dollar amount must trace to a draft amount by **absolute value** (sign tolerated). Allows the LLM to render "reduction of $7.50M" as "-$7.50M" stylistically without rejecting valid polishes.
- Action verbs (INCREASE / RELEASE) are independently enforced via the prompt and the structured executive-summary section.
- On failure, falls back to deterministic draft and surfaces the reason in `metadata.llmFallbackReason`.

### Re-seeding the demo
Seeding is gated by the `seeded` table. To force a re-seed: `DELETE FROM seeded;` then restart the api-server workflow. Current SEED_VERSION = v7.
