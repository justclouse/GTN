# Computation Spec — the deterministic engine

Every formula the engine applies, stated independent of the code so it can be
re-implemented or audited. The authoritative implementation is
`src/lib/data/ingest.ts` (`computeTables`), `src/lib/decompositionCore.ts`, and
`src/lib/agents/shared.ts`. This document is the ground truth a reproduction must
match; the acceptance test (`pnpm --filter @workspace/api-server run acceptance`)
checks the load-bearing parts of it.

Notation: for a given `product p`, `month m`, `reserve_category c`:
- `gross(p,m)` = `sales.gross_sales_dollars` for `(p,m)` — the **one denominator**.
- `accrued(p,m,c)` = `reserve_actuals.accrued_dollars`.
- `forecast(p,m,c)` = `reserve_forecast.forecast_dollars`.

All `%` values are stored as percentage points (e.g. `17.9`, not `0.179`).
"bps" = basis points = percentage-points × 100.

---

## 1. Reserve rates and variance (per product × month × category)

```
actualRate(p,m,c)   = accrued(p,m,c)  / gross(p,m) × 100          # "reserveRatePct"
forecastRate(p,m,c) = forecast(p,m,c) / gross(p,m) × 100          # derived, never stored
varianceDollars     = accrued(p,m,c) − forecast(p,m,c)            # uses ACCRUED, not paid
variancePct         = varianceDollars / forecast(p,m,c) × 100     # 0 if forecast = 0
```

- Both rates use the **same** `gross(p,m)`. This is what guarantees
  `(actualRate − forecastRate) × gross ≡ accrued − forecast = varianceDollars`.
- `actual_paid_dollars` is **not** used here. It is settlement data.
- Guard: if `gross(p,m) = 0`, rates are `0`. If `forecast = 0`, `variancePct = 0`.

## 2. Monthly rollup (per product × month)

```
totalReserve(p,m) = Σ over c of accrued(p,m,c)
netSales(p,m)     = gross(p,m) − totalReserve(p,m)
gtnPct(p,m)       = totalReserve(p,m) / gross(p,m) × 100
```

## 3. Channel mix (per product × month × channel)

```
channelMixPct(p,m,ch) = channel_sales.dollars(p,m,ch) / gross(p,m) × 100
```

Note the denominator is `sales.gross_sales_dollars`, **not** the sum of channel
dollars — so mix % reflects any reconciliation gap rather than hiding it.

## 4. Alerts (material variance) — per product × month × category

A reserve row raises an alert iff **both** thresholds are exceeded:

```
|varianceDollars| > $1,000,000   AND   |variancePct| > 5%
```

Severity by absolute variance:

```
|varianceDollars| ≥ $10,000,000 → critical
|varianceDollars| ≥ $5,000,000  → high
otherwise                        → medium
```

Each alert is enriched with the explaining business event (§7) — its
`event_type`, `description`, `rate_change_reason`, and `rate_drift_type`.

## 5. Variance decomposition (per material variance)

Decomposed against the **single forecast baseline**:

```
volumeEffect      = 0
priceEffect       = 0
channelMixEffect  = 0
rateEffect        = varianceDollars
timingEffect      = 0
totalVariance     = varianceDollars
```

**Why every effect but rate is zero (this is correct, not a stub):** because the
forecast is an explicit dollar input and the forecast rate is derived from the
same gross as the actual rate, the forecast already scales with realized volume,
price, and channel mix. There is therefore no *separable* volume / price / mix
component left in the variance — the entire gap is reserve-rate / assumption
drift. Anchoring on the forecast (rather than month-over-month) is the whole
point: a sustained drift shows up as `rateEffect = full variance`, not as a
near-zero rate effect with the movement hidden in a volume term.

Two properties the acceptance test enforces for every material row:
- **(a)** the five effects sum to `totalVariance` (exactly, by construction);
- **(b)** the largest-magnitude effect is `rateEffect` — i.e. the driver named in
  the narrative ("reserve rate / assumption gap") equals the largest computed
  effect.

> If your real data has genuine volume/price/mix drivers (e.g. the forecast is
> *not* re-derived against actual gross — see `REAL_DATA_MAPPING_NOTES.md` §2),
> this is the function to extend. Keep property (a): the effects must always
> reconcile to the total. Property (b) then becomes "the named driver is whichever
> effect is largest", which you must compute rather than assume.

## 6. Sustained rate drift (Sentinel) — per product × category, over months

```
driftBps(p,m,c) = (actualRate(p,m,c) − forecastRate(p,m,c)) × 100   # signed
```

A **SUSTAINED_RATE_DRIFT** finding fires when the trailing run of consecutive
months (ending at the latest month) all satisfy:

```
|driftBps| ≥ 150 bps   AND   same sign   for ≥ 2 consecutive months
```

Drift severity (absolute bps):

```
150–249 bps → medium
250–399 bps → high
≥ 400 bps   → critical
```

The **Assumption Registry** uses the same 150 bps floor to mark an assumption
`ACTION_NEEDED`.

### 6.1 Rate adjustment recommendation (flagship agent)

For every `product × category` whose **trailing drift run** qualifies, the engine
proposes a rebaselined forecast rate and sizes the dollar impact. The trailing run
is the consecutive months, ending at the latest month, where each month has
`|driftBps| ≥ 150` (§6) **and the same sign**; the run stops at the first month
that breaks either condition.

A recommendation is produced only when `runLength ≥ 2` (`SUSTAINED_DRIFT_MONTHS`).
Then, with `run` = the qualifying trailing months and `latest` = the most recent
month:

```
realizedRatePct        = mean over run of actualRate          # the run-average actual rate
currentForecastRatePct = forecastRate(latest)                 # latest month's forecast rate
recommendedRatePct     = realizedRatePct                      # rebaseline to realized
changeBps              = (recommendedRatePct − currentForecastRatePct) × 100
action                 = changeBps ≥ 0 ? INCREASE : RELEASE

catchUpDollars              = Σ over run of varianceDollars    # under/over-reserve already incurred
avgMonthlyGross            = (Σ over run of gross) / runLength
forwardQuarterlyImpactDollars = (changeBps / 10000) × avgMonthlyGross × 3
netSalesImpactDollars      = − catchUpDollars
```

Confidence band (`monthsSustained` = `runLength`):

```
recurring linked event AND monthsSustained ≥ 3 → High
monthsSustained ≥ 2                             → Medium
otherwise                                        → Low
```

Recommendations are sorted by `|changeBps|` descending (largest rate move first).

**Historical comparison (uses overlay history, not source facts):** the
recommendation's confidence narrative also reports how prior **approved decisions
of the same action** turned out — counts of `CORRECT` / `OVER_RESERVED` /
`UNDER_RESERVED` from the outcome overlay, plus the first instructive non-correct
note as a "lesson". This is the one place a prior decision's *outcome* informs a
computed field; it reads the authored decision/outcome overlays (see handoff
README, "engine-computed vs. authored"), not the six-file source contract. The
sized dollars and rate above are computed purely from inputs and do not depend on it.

## 7. Event → variance linking

An event *explains* a `(p,m,c)` reserve row when:

```
event.product_code = p  AND  event.reserve_category = c
AND  event.event_month ≤ m
AND  (event.recurring = true  OR  event.event_month = m)
```

When several qualify, the one with the **latest** `event_month` wins. The same
rule resolves `linkedAlertIds` at load. The `recurring` flag is what lets an event
detected in a prior month keep explaining later-month signals (carry-forward) —
auditor-relevant for sustained drifts.

## 8. Forward-looking risk classification (audit pack)

Per material alert, using a **12-month window ending at quarter end** for the
event lookup:

```
linked event is recurring      → Structural  (impact persists into future quarters)
linked event is non-recurring  → One-time    (true-up / discrete event)
no linked event                → Volatile    (no identifiable structural driver)
```

Per-driver next-quarter projection:

```
Q+1 impact(driver) = currentDollars × structuralWeight
structuralWeight   = dollar-weighted share of material variance whose linked
                     event is recurring
```

Confidence: `structuralWeight ≥ 70%` → High; `30–70%` → Medium; `< 30%` → Low.

## 9. Materiality test (audit pack §3.2)

A quarter's reserve adjustment is **material** if **any** of three thresholds is
met (logical OR), and each met threshold is surfaced explicitly so the prose can
name it:

```
total |variance| ≥ $1,000,000           (absolute)
OR  total |variance| ≥ 5% of reserves    (relative)
OR  largest single-event |variance| ≥ $5,000,000   (single-event)
```

This OR (not AND) is deliberate: a $7.5M single-event swing is material even if it
stays under 5 % of total reserves.

## 10. LLM polish preservation guard

The narrative is generated deterministically (§1–§9 figures), then optionally
polished by the LLM. The polish is accepted only if it preserves the numbers:

- **Forward check:** every signed dollar amount, percentage, product name, and
  category name in the deterministic draft appears in the polished output with the
  **same sign** (tolerance: 1 % on dollars, 0.05 pp on percentages).
- **Symmetric check:** every dollar amount in the polished output traces back to a
  draft amount by absolute value (sign tolerated, so "reduction of $7.50M" may
  render the value as negative stylistically).
- Action verbs (`INCREASE` / `RELEASE`) are independently enforced.
- On any failure the deterministic draft is shown and the reason recorded in
  `metadata.llmFallbackReason`.

This is the mechanism behind invariant #4 in the handoff README: the model may
paraphrase, but it cannot originate, drop, or flip a figure.

---

## Acceptance criterion

`pnpm --filter @workspace/api-server run acceptance` ingests the committed CSV
contract through the **real** pure pipeline (`parseCsv → validateDatasets →
computeTables`) and asserts:

1. the contract validates (row schemas + cross-file integrity);
2. `varianceDollars = accrued − forecast` for every reserve row (§1);
3. for every material variance: the five decomposition effects sum to the total
   (§5a) **and** the named driver (reserve rate) is the largest effect (§5b);
4. one alert per material reserve row (rule parity, §4);
5. `netSales = gross − Σreserves` and `gtn% = Σreserves / gross` for every month
   (§2).

It exits non-zero on the first violation. A reproduction that passes this test
preserves the load-bearing invariants; treat green as the bar for "the binding is
faithful".
