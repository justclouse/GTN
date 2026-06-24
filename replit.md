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

### Reserve Intelligence Agents (Phase 6)
Transforms the monitoring dashboard into a "Reserve Intelligence Platform". An Agent Center console plus 4 agents, an Assumption Registry, and Quarterly Review enhancements. **All agent outputs are COMPUTED live from `reserve_data` + `monthly_data` (rules + math, no hardcoded outputs)** — drop new data and every finding/recommendation recomputes. Evidence prose is generated from the same live numbers so card figures and narratives always agree. Only decision *overlays* are persisted.

#### Pages (artifacts/gtn-copilot/src/pages/agents)
- `/agents` — **Agent Center** console. Portfolio header stats (open/critical findings, approvals needed, assumptions at risk, material exposure, decision accuracy) + 4 agent cards (status ATTENTION/ACTIVE/NOMINAL) + Assumption Registry entry point. Backed by GET /api/agents.
- `/agents/sentinel` — **Reserve Sentinel** rules engine. 5 checks across every product × category: SUSTAINED_RATE_DRIFT (≥150bps for ≥2 consecutive months), MATERIAL_SHOCK, QUARTER_CLOSE_RISK, OFFSET_RISK, FORECAST_STALENESS. Row → Sheet with monthly evidence + linked alerts. GET /api/agents/sentinel.
- `/agents/assumptions` + `/agents/assumptions/:productCode/:reserveCategory` — **Assumption Registry**. Every product × reserve-category rate assumption scored for drift (settled actual − booked forecast, in bps); status ACTION_NEEDED/WATCH/STABLE. Detail page shows drift history with magnitude bars and links to the rate recommendation when actionable. GET /api/agents/assumptions, GET /api/agents/assumptions/:productCode/:reserveCategory.
- `/agents/rate-adjustment` + `/agents/rate-adjustment/:productCode/:reserveCategory` — **Rate Adjustment agent (flagship)**. Proposes a specific forecast-rate change sized from realized actuals, with catch-up dollars, forward quarterly impact, net-sales impact, linked business event (recurring/one-time), and a confidence score grounded in prior decision outcomes (historicalComparison + lesson). Detail page has Accept / Send for Review / Dismiss / Reset-to-Open decision actions. GET /api/agents/rate-recommendations, GET .../:productCode/:reserveCategory, POST .../:productCode/:reserveCategory/decide (UpdateRecommendationStatusBody{status,decidedBy?,note?}; strict 400 on invalid status).
- `/agents/variance-attribution` — **Variance Attribution agent**. Decomposes each material variance into drivers (primary + secondary + offsets reconciling to total), with whatHappened / financeInterpretation / recommendedFollowUp and confidence. Row → Sheet. GET /api/agents/variance-attribution(/:alertId).
- `/agents/outcomes` — **Outcome Learning agent**. The feedback loop: every approved decision scored CORRECT / OVER_RESERVED / UNDER_RESERVED / STILL_EVALUATING. Accuracy % + avg residual drift feed the Rate Adjustment confidence scores. GET /api/agents/outcomes.

#### Flagship demo story
CARD (Eliquis) Commercial_Rebates sustained drift: forecast stays flat-stale at 14.0% while actuals hold at ~17.9% across months 22-24. Sentinel's SUSTAINED_RATE_DRIFT fires (~+390bps); Rate Adjustment recommends INCREASE to ~17.9% (~+389bps vs forecast), ~$50.3M catch-up booking, forward quarterly impact, linked to recurring event BE-2025-CARD-001 (PBM Tier-2 rebate amendment). It is the single ACTION_NEEDED assumption.

#### Shared UI
`src/lib/agent-ui.tsx` holds the agent visual vocabulary (SeverityBadge, AgentStatusBadge, AssumptionStatusBadge, ConfidenceBadge, RecStatusBadge, QualityBadge, FINDING_TYPE_ICON, formatCategory, formatBps). "Agents" nav item (Bot icon) in layout.tsx.

#### Quarterly Review enhancements
`QuarterlyReview` payload now carries `agentFindings[]` (QuarterAgentFinding — Sentinel findings filtered to the quarter) and `decisionHistory[]` (DecisionHistoryEntry — all reserveDecisionsTable rows, newest-first). Rendered as "Agent Findings in {quarter}" + "Decision History" cards on /quarterly-review, inserted between Material Alerts and the Recommended Decision card.

#### Persistence (overlays only)
- `agentRecommendationsTable` — rate-recommendation status overlay (OPEN/ACCEPTED/DISMISSED/IN_REVIEW + decidedBy/note).
- `decisionOutcomesTable` — Outcome Learning scored results.
- Engine libs (lib): sentinel, assumptionRegistry, rateAdjustment, varianceAttribution, agentSummary — pure functions computing from the DB. API route file: artifacts/api-server/src/routes/agents.ts.

### Re-seeding the demo
Seeding is gated by the `seeded` table. To force a re-seed: `DELETE FROM seeded;` then restart the api-server workflow. Current SEED_VERSION = 2026-06-24.v10.

### Data Intake architecture (file-driven source-of-truth)
The platform is **file-driven**: all GTN source facts live in six committed CSV input files under `artifacts/api-server/data/` — the contract a data team (e.g. Genentech via Palantir AIP) populates from their core ontology. Everything downstream (rates, variances, alerts, agent findings) is **computed** from these inputs.

**The six input files** (`products`, `sales`, `channel_sales`, `reserve_actuals`, `reserve_forecast`, `business_events`). Forecast is an **explicit input column** (`reserve_forecast.csv` — one `forecast_dollars` per product×category×month). Every rate is derived as dollars/gross from a single source — this is what killed the old forecast-rate contradiction (14.0/15.9/13.6). Decisions/reviews/outcomes remain code-seeded demo overlays (institutional history, not GTN source facts).

**Pipeline**: 6 CSVs → validate (Zod, per the contract) → compute & load the existing tables (`monthly_data`, `channel_data`, `reserve_data`, `alerts`, `business_events`) → all existing downstream code keeps working unchanged.

**Engine libs** (`artifacts/api-server/src/lib/data/`): `contract.ts` (Zod row schemas + `DATA_FILES` specs — single source for column names/types), `generate.ts` (mock-data generator, `generate-data` npm script, emits the CSVs), `csv.ts` (parse/stringify), `ingest.ts` (read → validate → compute → load). `seedData.ts` calls `ingestFromDataDir()` then seeds overlays.

**Page** `/data-intake` (Database icon nav). Shows the contract (6 files + columns), live table counts, last run, per-file download/upload + validation errors, and an Ingest & Recompute action that replaces the dataset and recomputes everything. `ingestionRunsTable` records every run (seed + upload), surfaced as ingestion history.

**API** (`routes/dataIntake.ts`): GET /api/data-intake/status, GET /api/data-intake/template/:file, POST /api/data-intake/validate (no write), POST /api/data-intake/ingest (validate → replace → recompute; strict 400 on validation failure with per-file row errors).

**Decomposition** (`lib/decomposition.ts`): single forecast baseline — `rateEffect = totalVariance` exactly (other drivers 0), both rates derived from dollars+gross. Reconciles to the alert's total variance. The pure rule lives in `lib/decompositionCore.ts` (`decomposeFromVariance`, no DB import) so the DB-backed `computeDecomposition` and the handoff acceptance test assert the identical rule.

### Ontology Handoff Pack (artifacts/api-server/docs/handoff/)
Documentation + one acceptance test so a downstream Palantir Foundry/AIP ontology agent can reproduce the deterministic engine faithfully against real Genentech data without re-deriving numbers (scope is docs + test only — not connecting any ontology).
- `README.md` — states the **single-source-of-truth invariant** first as a hard constraint (every booked/displayed number computed once from dollars+units vs one explicit forecast input; LLM writes prose, never originates a figure), plus the engine-computed vs. authored-overlay split.
- `DATA_CONTRACT.md` — field dictionary for the 6 input CSVs (field/type/unit/grain/nullability/PK-FK/joins), mirrors `DATA_FILES` in `lib/data/contract.ts`.
- `COMPUTATION_SPEC.md` — every deterministic formula independent of code (rates, variance, rollup, mix, alerts, decomposition, sustained drift, rate-adjustment recommendation incl. catch-up/forward/confidence, event linking, forward-risk, materiality, LLM polish guard).
- `REAL_DATA_MAPPING_NOTES.md` — 3 real-data gaps: identifier reconciliation (NDC/material#/GL → crosswalk), forecast grain mismatch (quarterly/coarse → documented allocation-to-month rule), residual authored narrative prose.
- **Acceptance test**: `src/scripts/acceptance.ts` + `acceptance` npm script (`pnpm --filter @workspace/api-server run acceptance`). Ingests the committed CSVs via the real pure pipeline (parseCsv → validateDatasets → computeTables) and asserts contract validity, variance=accrued−forecast, decomposition reconciliation + named-driver-is-largest, alert/material rule parity, and monthly net/gtn% reconciliation. Bundled CJS; runs with NODE_ENV=production + DATABASE_URL fallback (no DB connection). Exits non-zero on first violation.
