---
name: GTN file-driven data architecture
description: How GTN source facts flow from CSV inputs through ingestion to computed tables; forecast-as-input rule and integrity invariants
---

# GTN Reserves — file-driven data architecture

## Source-of-truth is committed CSV input files, not the seeder
All GTN source facts live in CSV input files; the seeder ingests them (read →
validate → compute → load) into the existing tables, and everything downstream
(agents, decomposition, audit pack, quarterly review) consumes those tables
unchanged.
**Why:** the CSVs are the hand-off contract a data team (Genentech via Palantir
AIP) swaps for ontology output. Decisions/reviews/outcomes stay code-seeded as
demo overlays (institutional history, not GTN source facts).
**How to apply:** to change demo data, edit the generator or CSVs and re-ingest —
never reintroduce procedural row-building in the seeder (overlays only there).

## Forecast is an EXPLICIT input column — single rate source
Forecast arrives as one dollar figure per product×category×month; every rate is
derived as dollars/gross (actual = accrued/gross, forecast = forecast/gross),
both off the same gross denominator.
**Why:** previously the forecast rate was derived three different ways, producing
a contradiction across screens. One explicit input dollar figure over a single
gross removes the ambiguity; decomposition then sets rateEffect = totalVariance
exactly off this single baseline.
**How to apply:** never compute a forecast rate from a plan/base-rate constant;
always read the forecast dollars and divide by the same gross used for the actual.

## Ingestion integrity invariants (cross-file, post row-validation)
Beyond per-row Zod typing, ingestion enforces cross-file integrity before any
write: FK to products, gross-sales row existence (the rate denominator), unique
grain keys, and **actual ↔ forecast grain parity** (every reserve_actuals grain
must have a matching reserve_forecast grain and vice versa).
**Why:** the variance engine joins actual→forecast by grain and falls back to
forecast=0 when missing — which would silently report a full accrual as variance.
Parity makes that impossible. CSV boolean cells are strict: blank = false, but any
other unrecognized token errors rather than silently coercing to false (it drives
recurring/methodology forward-risk logic).
**How to apply:** ingest validates → replaces dataset → recomputes; on any
validation/integrity failure it returns 400 with per-file row errors and does NOT
mutate the dataset. Keep new derived joins guarded by an integrity invariant
rather than a silent `?? 0` fallback.

## Flagship demo numbers are DATA-derived — keep replit.md in sync
The CARD/Commercial flagship (forecast flat-stale, actual sustained higher) is
computed live from the CSVs, not hardcoded, so magnitudes shift when the
generator/data changes.
**Why:** replit.md documents specific flagship figures and SEED_VERSION; stale
numbers there mislead.
**How to apply:** after any data/generator change, re-verify the flagship across
Sentinel / Assumptions / Rate Adjustment via the API and update the flagship line
+ SEED_VERSION in replit.md.
