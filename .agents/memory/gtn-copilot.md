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

## Re-seeding
Seeding is gated by the `seeded` table + a `SEED_VERSION` string. To force re-seed:
`DELETE FROM seeded;` then restart the api-server workflow. Bump `SEED_VERSION` when
seed logic changes so it re-runs automatically.
