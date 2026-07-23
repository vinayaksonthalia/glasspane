# M4 Evidence — Dashboards + Alerts LIVE via APIs (Jul 18, 2026)

## Imported (POST /api/v1/dashboards → 201; rules POST /api/v2/rules → 201)

Dashboards (live IDs):
- `019f71eb-9e56-714c-8c1e-60d2100e37a9` GLASSPANE / Web Vitals
- `019f71eb-9e6d-76e5-b08d-d4a0c4f2b3fb` GLASSPANE / Errors
- `019f71eb-9e82-7ede-b59e-390cbc091f0a` GLASSPANE / Sessions & Interactions

Alert rules (channels: argus-webhook — deliberate: GLASSPANE alerts page ARGUS, E6):
- GLASSPANE: browser error spike (metric browser.errors.count, in-total > 10/5m)
- GLASSPANE: p75 INP regression by route (inp.bucket p75 > 500 ms)
- GLASSPANE: p75 LCP above 4s (lcp.bucket p75 > 4000 ms)

## Schema drift found live and fixed in the shipped JSONs

1. Metric aggregations with empty `temporality`/`timeAggregation` return 0/garbage on
   v0.132.2 — histogram buckets need `temporality:"delta", timeAggregation:"rate",
   spaceAggregation:"p75"`; counters need `increase`+`sum`. (The unfixed INP/LCP alert
   versions instantly false-FIRED; fixed versions sit correctly inactive.)
2. Table-panel `orderBy: "#SIGNOZ_VALUE"` is dead in v5 — must be the aggregation
   expression string (`count()`); the Top-error-groups table rendered empty until fixed.
3. TEXTBOX dashboard variables need `selectedValue` (not just `textboxValue`) to apply
   on first render — otherwise every panel filtered by `$service.name` shows No Data.
4. Rules API is /api/v2/rules and requires ≥1 channel per threshold (import.sh updated).

## Real data verified on the panels (from the 10-session Playwright traffic bot)

- Web Vitals: p75 LCP 375 ms, INP 87 ms, TTFB 75 ms, FCP 300 ms + over-time panels with
  Google Good/Poor threshold lines. (CLS: headless Chrome produces no layout shifts →
  CLS panel honestly shows No Data; noted as demo caveat.)
- Errors: 9 errors, 8 affected sessions, 8 affected users; Top error groups table:
  `f5ce2f7870b8e7cf TypeError e.map/t.map is not a function` (5x) and
  `d23c8182f3d0e0cc Cannot read properties of undefined (reading 'compute')` (2x — the
  feature-flag bug, occurs ONLY with new-checkout+express-pay both on).
- Sessions: 23 sessions, 24 page loads, session starts over time, top routes, page.load
  duration by route.

Screenshots: `screenshots/m4-01-dashboard-web-vitals.png`, `m4-02-dashboard-errors.png`,
`m4-03-dashboard-sessions.png`, `m4-04-alert-rules.png`.

## Traffic bot sessions (scratchpad/traffic_bot.py — all real Chrome)

4 shoppers (2 mobile UA/viewport), 2 v1.4.3 cart-breakers, 1 rage/dead-clicker,
1 flag-bug session (new-checkout+express-pay), 1 flag-control (new-checkout only → NO
error, verified 0), 1 privacy prober (typed vinayak.secret@example.com + SECRETCODE… →
verified 0 occurrences across logs bodies/attrs, span attrs, metric labels in ClickHouse).
