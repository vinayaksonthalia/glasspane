# M6 Evidence — Rage/dead clicks + SPA routes + extraordinary panels LIVE (Jul 18, 2026)

## Rage & dead clicks (real Playwright rage burst on the Mystery button)

ClickHouse verification (session 7fa544ff-77d4-41b1-866d-eb3a4e2232d3):
```
button#dead-button  rage_click=true   x1   (5-click burst → exactly one rage span)
button#dead-button  dead_click=true   x6
```
Across all traffic, the "Frustration hotspots" table panel (E5, sessions dashboard) shows:
button#dead-button 14 · button#break.danger 5 · button#subscribe 2 clicks — the exact
broken selector, PM-readable, native in SigNoz. Screenshot: m6-02-sessions-rage-heatmap-broken-stitch.png

## SPA route-change spans (real History API navigation)

Session ec23f56c-…: `route.change / → /cart`, `/cart → /order/:id` (route templating
collapsed /order/12345), `/order/:id → /cart` (popstate). Verified in ClickHouse; the
sessions dashboard now shows /cart and /order/:id in Page popularity + Top routes.

## E2 — Broken-stitch detector (ClickHouse-SQL value panel)

Frontend `HTTP *` spans whose trace contains NO SERVER span (context-propagation
failures). Generated 2 real broken fetches to an uninstrumented endpoint (/api-legacy/*)
→ panel reads **2**. SQL uses the resource-filter/ts_bucket patterns + GLOBAL NOT IN.

## E3 — Feature-flag debugging (errors dashboard panel)

`Errors by feature-flag combination`: `["new-checkout","express-pay"] → 2` — the
express-pay TypeError occurs ONLY when both flags are on (flag-control session with
new-checkout alone: 0 errors, verified). Flags stamped by `Glasspane.setFlags()`.

## Symbolication-gaps panel (NOT EXISTS)

`stack.symbolicated NOT EXISTS OR stack.symbolicated = false` catches errors that
bypassed the symbolicator or missed a sourcemap — grouped by service.version + type.

Screenshots: m6-01-errors-flags-and-symbolication-gaps.png, m6-02-sessions-rage-heatmap-broken-stitch.png
