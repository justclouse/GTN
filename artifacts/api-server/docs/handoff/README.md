# GTN Reserves Engine — Ontology Handoff Pack

This folder is the contract for a downstream team (e.g. Genentech, binding their
core ontology via Palantir Foundry / AIP) to **reproduce the GTN reserves engine
faithfully against real data** — without re-deriving numbers and breaking the
property that makes the tool defensible.

Read the documents in this order:

1. **This file** — the single-source-of-truth invariant (below). Read it first;
   everything else exists to protect it.
2. [`DATA_CONTRACT.md`](./DATA_CONTRACT.md) — the six input files: every field,
   type, unit, grain, nullability, and how the files join. This is what you
   populate from the ontology.
3. [`COMPUTATION_SPEC.md`](./COMPUTATION_SPEC.md) — every deterministic formula,
   stated independent of the code, so the engine can be re-implemented or audited
   line by line.
4. [`REAL_DATA_MAPPING_NOTES.md`](./REAL_DATA_MAPPING_NOTES.md) — the three places
   real data differs from the synthetic seed, and what to do about each.
5. The **acceptance test** (`src/scripts/acceptance.ts`, run via
   `pnpm --filter @workspace/api-server run acceptance`) — the executable
   acceptance criterion. If your data passes it, the invariants below hold.

---

## THE SINGLE SOURCE OF TRUTH INVARIANT (hard constraint)

> **Every number the application books or displays is computed exactly once, by
> the deterministic engine, from dollar and unit inputs measured against one
> explicit forecast input. No number is ever originated, re-derived, or restated
> anywhere else — and the language model never produces a figure, only prose
> around figures the engine already computed.**

Concretely, this decomposes into four rules that must all stay true:

1. **One denominator.** Every reserve rate is `reserve_dollars ÷ gross_sales_dollars`,
   where `gross_sales_dollars` comes from exactly one place: `sales.csv` for that
   `product × month`. Channel mix, GTN %, and net sales use the same denominator.
   Rates are **never** an input — supplying a rate column is the bug this whole
   architecture exists to prevent (it is what produced the old
   14.0 % / 15.9 % / 13.6 % contradiction for a single forecast).

2. **One forecast.** "Forecast" is a single explicit dollar value per
   `product × month × reserve_category` (`reserve_forecast.csv`). The forecast
   rate is derived from it (`forecast_dollars ÷ gross`) using the **same** gross
   as the actual rate. Variance is `accrued_dollars − forecast_dollars`. There is
   no second forecast and no separately-stored forecast rate.

3. **Compute once, read everywhere.** The engine derives the application tables
   (`monthly_data`, `channel_data`, `reserve_data`, `alerts`, `business_events`)
   once, at ingest. Agents, decomposition, the audit pack, and the quarterly
   review all read those derived tables. They do **not** re-derive a rate or a
   variance from raw inputs on their own — if they did, two screens could disagree.

4. **The LLM writes prose, never numbers.** Narrative text is generated from the
   already-computed figures and is checked by a preservation guard: every signed
   dollar amount, percentage, product name, and category name in the deterministic
   draft must survive into the polished prose with the same sign (within rounding
   tolerance). If the model drops, invents, or flips a figure, the polish is
   rejected and the deterministic draft is shown instead.

**Why it matters:** the tool's value to a finance team is that the figures are
auditable and reproducible. The moment a number is computed in two places, or the
LLM is allowed to originate one, the figures can silently diverge and the audit
pack stops being defensible. Preserve the invariant above all stylistic or
convenience concerns.

## What is engine-computed vs. authored

- **Computed from inputs (never hand-set):** all reserve rates, variances,
  alerts, channel mix, GTN %, net sales, sentinel findings, assumption drift,
  rate recommendations, variance attribution, materiality triggers, forward
  projections.
- **Authored institutional history (demo overlays, not GTN source facts):**
  reserve decisions, quarterly reviews, and outcome scores. These are seeded as
  illustrative history. In production they would come from the customer's own
  decision records, but they are **not** part of the six-file source contract and
  do not feed any computed number except where a prior decision's outcome informs
  a confidence score.
