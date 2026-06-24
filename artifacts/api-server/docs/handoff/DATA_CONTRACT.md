# Data Contract — the six input files

These six CSV files are the **complete source-of-truth input** to the GTN reserves
engine. Populate them from the ontology; everything downstream is computed (see
`COMPUTATION_SPEC.md`). The authoritative machine-readable version of this contract
is `src/lib/data/contract.ts` (`DATA_FILES` + the Zod row schemas) — this document
mirrors it for humans. If the two ever disagree, the code wins; fix the doc.

Files live in `artifacts/api-server/data/`. Each file has a header row; column
order is not significant (parsed by name). All files are UTF-8 CSV.

## Conventions

- **`month`** is an integer month index where **`1 = Jan 2024`**, `2 = Feb 2024`,
  … monotonically. It is the universal time key; there is no separate date column
  in the fact files. (Business events additionally carry a human label.)
- **Dollars** are plain numbers in USD (e.g. `123456.78`), no currency symbol or
  thousands separators.
- **Booleans** accept `true`/`false` (case-insensitive); `1`/`0` and `yes`/`no`
  are also accepted by the parser. Emit `true`/`false`.
- **Required** = must be present and non-empty. Optional columns may be blank.
- **Rates are never present in any input file.** Every rate is derived. Do not add
  a rate column.

## Join model

```
products (code) ──1:N──> sales           (product_code, month)
                ──1:N──> channel_sales    (product_code, month, channel)
                ──1:N──> reserve_actuals  (product_code, month, reserve_category)
                ──1:N──> reserve_forecast (product_code, month, reserve_category)
                ──1:N──> business_events  (product_code, reserve_category, event_month)
```

- Every `product_code` in every fact file MUST exist in `products.code`.
- `sales` is the **denominator table**: there must be exactly one `sales` row per
  `product × month` that any reserve/channel row references. The integrity check
  enforces that the row *exists*; it does not require `gross_sales_dollars > 0`. A
  zero (or missing) gross is tolerated but degrades gracefully — every rate, mix %,
  and GTN % for that `product × month` is then computed as `0` rather than dividing
  by zero. For meaningful output, supply `gross_sales_dollars > 0` for every
  `product × month` that has reserve or channel activity.
- `reserve_actuals` and `reserve_forecast` MUST share the same grain — for every
  `(product_code, month, reserve_category)` actual there must be a matching
  forecast row, and vice versa. A missing forecast silently becomes a 100 %
  variance; the integrity check rejects this at ingest.
- Each grain key must be **unique** within its file (no duplicate
  `product × month`, `product × month × channel`, `product × month × category`,
  or `event_id`).

---

## 1. `products.csv` — Product master
*Grain: one row per product.* The portfolio of marketed drugs being monitored.

| column | type | unit | req | description |
|---|---|---|---|---|
| `code` | string | — | ✔ | **PK.** Stable product code (e.g. `CARD`). |
| `name` | string | — | ✔ | Brand name (e.g. `Eliquis`). |
| `therapeutic_area` | string | — | ✔ | Therapeutic area. |
| `annual_cost_per_patient` | number | USD | ✔ | Annual cost per patient. |
| `primary_channels` | string | — | ✕ | Free-text channel summary (display only). |

## 2. `sales.csv` — Gross sales fact (**the denominator**)
*Grain: one row per product × month.* Units, WAC, and gross dollars. The
denominator for **every** reserve rate, channel mix %, and GTN %.

| column | type | unit | req | description |
|---|---|---|---|---|
| `product_code` | string | — | ✔ | **FK → products.code.** |
| `month` | integer | month idx | ✔ | **PK part.** 1 = Jan 2024. |
| `gross_sales_units` | number | units | ✔ | Units sold in the month. |
| `wac` | number | USD/unit | ✔ | Wholesale acquisition cost per unit. |
| `gross_sales_dollars` | number | USD | ✔ | Gross sales. **Authoritative denominator** (≈ units × WAC, but this column governs). |

## 3. `channel_sales.csv` — Gross sales by channel
*Grain: one row per product × month × channel.* Splits gross sales across
distribution channels; drives channel mix.

| column | type | unit | req | description |
|---|---|---|---|---|
| `product_code` | string | — | ✔ | **FK → products.code.** |
| `month` | integer | month idx | ✔ | **PK part.** 1 = Jan 2024. |
| `channel` | string | — | ✔ | **PK part.** e.g. `Commercial`, `340B`, `Medicare_Part_D`. |
| `units` | number | units | ✔ | Units in this channel for the month. |
| `dollars` | number | USD | ✔ | Gross dollars in this channel for the month. |

> The sum of `dollars` across channels for a `product × month` should equal that
> month's `sales.gross_sales_dollars`. Mix % is computed against the `sales`
> figure (the single denominator), so a small reconciliation gap shows up as mix
> not summing to exactly 100 % rather than as two different gross numbers.

## 4. `reserve_actuals.csv` — Realized reserve accruals & payments
*Grain: one row per product × month × reserve category.* The **actual** side of
every variance.

| column | type | unit | req | description |
|---|---|---|---|---|
| `product_code` | string | — | ✔ | **FK → products.code.** |
| `month` | integer | month idx | ✔ | **PK part.** 1 = Jan 2024. |
| `reserve_category` | string | — | ✔ | **PK part.** GTN reserve category (e.g. `Commercial_Rebates`, `340B_Chargebacks`). |
| `accrued_dollars` | number | USD | ✔ | Reserve **accrued (booked)** this month. **This is the figure variance is measured on.** |
| `actual_paid_dollars` | number | USD | ✔ | Reserve actually paid/settled this month. Carried for settlement/lag analysis; **not** used in the variance. |

> **Critical:** variance uses `accrued_dollars`, **not** `actual_paid_dollars`.
> Accrual is the booked estimate the forecast is judged against; payment is a
> later cash event. Keep them distinct.

## 5. `reserve_forecast.csv` — Forecasted reserve dollars (**the one forecast**)
*Grain: one row per product × month × reserve category.* The standing
plan/assumption. The single source of truth for "forecast".

| column | type | unit | req | description |
|---|---|---|---|---|
| `product_code` | string | — | ✔ | **FK → products.code.** |
| `month` | integer | month idx | ✔ | **PK part.** 1 = Jan 2024. |
| `reserve_category` | string | — | ✔ | **PK part.** GTN reserve category. |
| `forecast_dollars` | number | USD | ✔ | Forecasted reserve for the category this month. **Variance = `accrued_dollars − forecast_dollars`.** |

> Must align 1:1 in grain with `reserve_actuals`. The forecast **rate** is never
> stored — it is derived as `forecast_dollars ÷ gross`.

## 6. `business_events.csv` — Real-world causes of variance
*Grain: one row per business event.* Contract amendments, statutory recalcs,
program redesigns. Provides audit-grade evidence and rate-change rationale, and
classifies whether a variance is structural (recurring) or one-time.

| column | type | unit | req | description |
|---|---|---|---|---|
| `event_id` | string | — | ✔ | **PK.** Stable id (e.g. `BE-2025-CARD-001`). |
| `event_type` | string | — | ✔ | Event category label. |
| `event_month` | integer | month idx | ✔ | Month the event takes effect, 1 = Jan 2024. |
| `event_date_label` | string | — | ✔ | Human-readable effective date. |
| `product_code` | string | — | ✔ | **FK → products.code.** |
| `reserve_category` | string | — | ✔ | Affected GTN reserve category. |
| `source` | string | — | ✔ | Evidence source system (e.g. `Contract Master`, `CMS Claim File`). |
| `source_ref` | string | — | ✔ | Evidence reference id. |
| `description` | string | — | ✕ | Narrative description of the event. |
| `rate_drift_type` | enum | — | ✔ | One of: `STATUTORY`, `CONTRACT`, `PROGRAM`, `METHODOLOGY`, `MIX`, `UTILIZATION`. |
| `rate_change_reason` | string | — | ✕ | One-line rate-movement rationale (from→to + lever). |
| `tagged_by` | string | — | ✔ | Analyst who tagged the event. |
| `tagged_at_label` | string | — | ✔ | Date the event was tagged. |
| `confidence` | enum | — | ✔ | One of: `High`, `Medium`, `Low` (attribution confidence). |
| `is_methodology_change` | boolean | — | ✔ | Whether the event changes accrual methodology. |
| `recurring` | boolean | — | ✔ | Whether the rate impact persists into future quarters. **Drives structural vs. one-time classification and event→alert linking.** |

> Enum values for `rate_drift_type` and `confidence` are defined once in
> `contract.ts` (`RATE_DRIFT_TYPES`, `CONFIDENCE_LEVELS`). Treat those constants
> as authoritative if this list and the code drift apart.
