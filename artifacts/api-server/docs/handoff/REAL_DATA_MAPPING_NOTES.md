# Real-Data Mapping Notes

The engine was built and verified against a **synthetic seed**. Real Genentech
data, surfaced through the Foundry/AIP ontology, will differ from that seed in
three specific ways. Each is a place where a naïve "fill the CSVs from the
ontology" mapping will either fail validation or silently distort the computed
numbers. Handle all three before trusting the output.

None of these change the engine math or the single-source-of-truth invariant —
they are all about getting *correct inputs into the six-file contract*.

---

## 1. Identifier reconciliation — real keys are not `product × category`

**The gap.** The contract keys facts on a short `product_code` (e.g. `CARD`) and a
human `reserve_category` string (e.g. `Commercial_Rebates`). Real source systems
do not use these keys:

- Products are identified by **NDC** (often many NDCs — pack sizes, presentations —
  per marketed brand), **material numbers** (SAP/ERP), and sometimes internal
  brand codes that differ by system.
- Reserve categories map to **GL accounts / cost elements** and contract/program
  identifiers, not to a single tidy label. The same economic category may be split
  across several GL accounts, or named differently per affiliate.

**What to do.** Build an explicit **crosswalk** *upstream* of the contract, owned
by the customer:

- `NDC / material# → product_code` (collapse the many-to-one to the brand grain the
  tool monitors; decide and document how you aggregate sub-SKUs into one
  `sales` / `gross_sales_dollars` per `product × month`).
- `GL account / cost element → reserve_category` (map to the closed category
  vocabulary the tool uses; if a real category has no home, add it to the
  vocabulary deliberately rather than forcing it into a near-match).

Keep the crosswalk versioned and auditable — it is itself a source of variance if
it changes mid-stream. The contract's FK and uniqueness checks will reject orphan
or duplicated keys, so a broken crosswalk fails loudly at ingest rather than
producing wrong rates.

## 2. Grain mismatch — forecast may not be monthly-by-category

**The gap.** The contract requires `reserve_forecast` at the **exact same grain**
as `reserve_actuals`: one `forecast_dollars` per `product × month ×
reserve_category`. Real forecasts frequently arrive at a **coarser grain**:

- **Quarterly** (or annual) rather than monthly.
- **Product-level or category-group level** rather than per individual category.
- As a **rate or ratio** ("assume 14 %") rather than a dollar figure.

If you leave a finer-grain actual without a matching forecast row, the integrity
check flags it; if you fabricate `forecast_dollars = 0`, you manufacture a 100 %
variance. Both are wrong.

**What to do.** Define an explicit, documented **allocation rule** that expands the
coarse forecast down to the contract grain *before* writing
`reserve_forecast.csv`:

- **Coarser time → month:** allocate a quarterly forecast to its months. Prefer a
  driver-based split (e.g. by that month's `gross_sales_dollars` share of the
  quarter) over a flat ÷3, so the forecast tracks realized seasonality the way the
  engine assumes. Document which driver you used.
- **Coarser hierarchy → category:** allocate a group forecast across its categories
  by a stated basis (historical mix, plan mix).
- **Rate → dollars:** if the plan is expressed as a rate, convert with the **same
  gross** the engine uses: `forecast_dollars = planRate × gross(p,m) / 100`. Do
  **not** store the rate — store the resulting dollars. (Storing a rate is exactly
  the failure mode this architecture removed.)

The allocation rule is a modeling choice with audit consequences: write it down,
keep it stable, and treat a change to it as a methodology change (it will move
variances).

## 3. Residual authored narrative prose

**The gap.** A small amount of *prose* in the demo is authored rather than computed
— it describes the synthetic story and will read as wrong against real data even
though no computed number depends on it:

- **Decision / review / outcome overlays** (decisions, quarterly reviews, outcome
  scores) are seeded as illustrative institutional history. They are **not** part
  of the six-file contract. In production they must come from the customer's own
  decision records; until then, their narrative text and any figures inside it
  reflect the synthetic seed, not real data.
- **`business_events.description` / `rate_change_reason`** are free-text inputs you
  control via the contract — but in the seed they are written to match the
  synthetic flagship (e.g. the CARD PBM rebate amendment). Replace them with the
  real event narratives when you load real events.
- **The audit-pack executive-summary draft** references a "four-effect bridge
  (volume × price × mix × rate)". On the current single-forecast seed that bridge
  collapses to pure rate (see `COMPUTATION_SPEC.md` §5). If you extend the
  decomposition to carry genuine non-rate effects, update that prose so the
  narrative matches what the engine actually computes — the preservation guard
  checks numbers, not this framing sentence.

**What to do.** Treat authored prose as demo scaffolding. Before a real run: drop
or replace the seeded decision/review/outcome overlays with real records, load
real `business_events` text, and re-check any narrative that names a specific
driver mix against the decomposition you are actually running. No computed figure
depends on this prose, but a finance reader will lose trust if the words contradict
the numbers.

---

## Checklist before trusting real-data output

- [ ] Crosswalk (NDC/material# → product_code, GL → reserve_category) built,
      versioned, and producing unique, FK-valid keys.
- [ ] Forecast allocated to `product × month × reserve_category` dollars by a
      documented rule; no rates stored, no fabricated zeros.
- [ ] `accrued_dollars` (booked) used for variance; `actual_paid_dollars`
      populated separately, not conflated.
- [ ] Seeded decision/review/outcome overlays replaced with real records (or
      clearly labelled as illustrative).
- [ ] Real `business_events` text + `recurring`/`rate_drift_type` flags loaded.
- [ ] `pnpm --filter @workspace/api-server run acceptance` passes on the real
      dataset (validates the contract and the engine invariants end-to-end).
