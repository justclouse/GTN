---
name: GTN Co-Pilot conventions
description: Non-obvious build/codegen conventions for the GTN Reserves AI Co-Pilot monorepo
---

# GTN Reserves AI Co-Pilot — durable conventions

## Generated query hooks require an explicit `queryKey`
The Orval codegen in this repo emits React Query hooks that **require** an explicit
`queryKey` in the `query` options object whenever you pass any `query` options
(e.g. `enabled`). Pattern:
```ts
useGetX(args, { query: { enabled, queryKey: getGetXQueryKey(args) } })
```
**Why:** a codegen config change made `queryKey` non-optional; omitting it breaks
typecheck even though older call sites compiled. Mirror `variance-detail.tsx`.
**How to apply:** any new parameterized hook call site, and watch for regressions in
pre-existing pages (this bit `audit-pack.tsx`) after re-running codegen.

## API path verb conventions
- Rate-recommendation decision endpoint is `POST .../rate-recommendations/:productCode/:reserveCategory/decision` (suffix is `/decision`, not `/decide`).
- All artifact services route through the shared proxy at `localhost:80` — never hit service ports directly. The api-server lives under `/api`.

## Decision overlay semantics
Resetting a rate recommendation to `OPEN` clears `decidedBy`/`decidedAt`/`note` in
`agentRecommendationsTable` so the audit overlay never carries a stale decider against
an undecided rec. **Why:** this is an auditor-defensible tool; overlays are the only
persisted state and must not lie about who decided what.

## Agent rate derivation — the critical top-down wiring fact
The Reserve Intelligence agents do **not** read `reserve_data.reserveRatePct`. Every
rate (and therefore every drift/finding/recommendation) is **derived** in
`loadSnapshot` (agents/shared.ts) as `accruedReserveDollars / grossSalesDollars` and
`forecastReserveDollars / grossSalesDollars`, joining `monthly_data` ↔ `reserve_data`
by `productCode + month`.
**Why it matters:** a `reserve_data` row with no matching `monthly_data` gross
resolves to a 0% rate (the `?? 0` fallback) → driftBps 0 → agents silently flag
nothing. A `loadSnapshot` integrity guard now logs a `logger.warn` listing the
missing (productCode, month) pairs so a real source-data drop-in surfaces the gap
instead of failing quietly.
**How to apply:** when loading real source data, ensure `monthly_data` has a row with
`gross_sales_dollars > 0` for **every** (productCode, month) present in
`reserve_data`. `month` is an integer index, not a date.

## Time epoch coupling
`month` is a 1-based integer index where **Month 1 = Jan 2024** (hardcoded in the
agents/shared.ts time helpers). Drift/variance/materiality math is epoch-independent
(all relative), but the displayed year/quarter **labels** assume the 2024 base. Real
data must follow the same month-index convention or the labels (not the math) drift.

## Re-seeding
Seeding is gated by the `seeded` table + a `SEED_VERSION` string. To force re-seed:
`DELETE FROM seeded;` then restart the api-server workflow. Bump `SEED_VERSION` when
seed logic changes so it re-runs automatically.
