# M2 Evidence — LIVE E2E: real browser session → SigNoz (Jul 18, 2026)

Real Chrome (Playwright, channel=chrome) drove Meridian at http://localhost:3333/?otlp=1:
browse → add 2 products → slow Checkout → Break the cart → reload. SDK exported OTLP/HTTP
JSON directly from the browser to :4318 (CORS enabled on the ingester otlp receiver).

## Session

- `session.id = 9c56fc9f-157e-4298-8f1c-3ec4b324c53e` (stable across reload, sessionStorage)
- `user.pseudo_id = 52c90388-86ba-4f45-9110-f1255908460a`

## Browser spans in SigNoz (service.name = meridian-web), queried via /api/v5/query_range

```
2026-07-17T20:45:05.268Z page.load        6cbe58ea9785d11b9eac5537efbdc48b   71.0 ms
2026-07-17T20:45:05.337Z HTTP GET         507c88b83feaaacec49effe4e867ec47    2.0 ms
2026-07-17T20:45:08.891Z HTTP POST        4aaf7e6efe1ba202fbc89c32db5c254c 2506.0 ms
2026-07-17T20:45:08.891Z user.click       4aaf7e6efe1ba202fbc89c32db5c254c 2506.0 ms
2026-07-17T20:45:12.543Z user.interaction 471189402a2a1ac9994fd2dd3a020792    0.0 ms  (dead click on #break)
2026-07-17T20:45:12.952Z page.load        55e160e06f8905ff3ad008a8eed5ba9c   64.0 ms
2026-07-17T20:45:13.015Z HTTP GET         ccfe4a9e31bb638061f1cfc0a4fba390    2.0 ms
```

## THE MONEY SHOT — one stitched trace, trace_id `4aaf7e6efe1ba202fbc89c32db5c254c`

```
user.click               svc=meridian-web   span=318d631159e835e1 parent=(ROOT)
└ HTTP POST              svc=meridian-web   span=190477311eaa30c6 parent=318d631159e835e1
  └ POST /api/checkout   svc=meridian-api   span=9410c8a47a9ce311 parent=190477311eaa30c6
    └ checkout.process   svc=meridian-api   span=843101a94b93d555 parent=9410c8a47a9ce311  (2.50 s)
```

A user's finger → browser fetch (W3C traceparent injected by the SDK) → Node backend
SERVER span → the slow work span. One trace_id, four spans, two services.
Screenshot: `screenshots/m2-01-stitched-trace-click-to-backend.png` (SigNoz trace view,
"meridian-web — user.click, 2.51 s, Spans: 4").

New SDK capability shipped for this (interaction tracing): a click that causes network
activity becomes the ROOT span (`user.click`, attrs interaction.target/request_count);
fetches within the 1 s attach window join its trace. Covered by
`packages/browser/test/interaction.test.ts` (60 SDK tests green, bundle 9.14 KB gz ≤ 15 KB gate).

## Web Vitals as metrics (verified queryable)

ClickHouse `signoz_metrics`: `browser.web_vitals.{lcp,fcp,inp,ttfb}.{bucket,sum,count,min,max}`
(+ `browser.errors.count`, `browser.sessions.count`), delta histograms with `le` buckets,
labels incl. page.route/device.type/connection.type/web_vital.rating.

query_range p75(LCP) by route → `route "/" p75 = 375 ms`:
`aggregations:[{metricName:"browser.web_vitals.lcp.bucket",temporality:"delta",timeAggregation:"rate",spaceAggregation:"p75"}]`

## JS error as OTel log (minified, pre-symbolication)

```
severity=ERROR body='Uncaught TypeError: t.map is not a function'
exception.type=TypeError
exception.stacktrace: at o (http://localhost:3333/dist/shop.min.js:1:29)
                      at r (http://localhost:3333/dist/shop.min.js:1:181)
                      at HTMLButtonElement.<anonymous> (.../shop.min.js:1:1042)
session.id=9c56fc9f-157e-4298-8f1c-3ec4b324c53e  page.route=/
```

## Environment fixes made (documented, revertable)

1. `signoz/pours/deployment/ingester/ingester.yaml` — added `receivers.otlp.protocols.http.cors`
   (origins :3333/:3399). Preflight verified 204 with correct Access-Control-Allow-*.
2. `telemetrystore/clickhouse/config-0-0.yaml` — UDF glob `'*function.yaml'` never matched the
   mounted `functions.yaml`; histogramQuantile was NEVER loaded (all histogram-percentile
   queries in this deployment 500'd — pre-existing platform bug, found via SigNoz query logs).
3. `telemetrystore/clickhouse/functions.yaml` — `quantile` arg was `Array(Float64)`, SigNoz
   generates scalar calls → TYPE_MISMATCH. Fixed to `Float64` (matches upstream custom-function.xml).
   After fixes: `SELECT histogramQuantile(...)` works; p75 queries return data.

### histogramQuantile UDF — apply / revert (for a stranger on the same pours build)

Apply (all paths relative to `signoz/pours/deployment/`):
1. In `telemetrystore/clickhouse/config-0-0.yaml`, change the
   `user_defined_executable_functions_config` glob from `'*function.yaml'` to
   `'*functions.yaml'` (or `'*.yaml'`) so the mounted `functions.yaml` actually matches.
2. In `telemetrystore/clickhouse/functions.yaml`, change the `quantile` argument type
   `Array(Float64)` → `Float64` (SigNoz emits scalar calls; upstream
   `custom-function.xml` agrees).
3. `docker compose restart` the ClickHouse (telemetrystore) container, then verify:
   `SELECT histogramQuantile([1.0,2.0],[1.0,2.0],0.75)` returns a number instead of
   UNKNOWN_FUNCTION / TYPE_MISMATCH.

Revert: restore the two original values (glob `'*function.yaml'`, arg
`Array(Float64)`) and restart the same container — this returns the deployment to its
(broken-percentiles) stock state. Symptom if unapplied: every p75/p99 histogram panel
and the two vitals alert rules 500 with an UNKNOWN_FUNCTION or type-mismatch error.

Demo backend (apps/demo-webshop/server.js) is now OTel-instrumented by hand (same thin-OTLP
philosophy as the SDK, zero deps): SERVER span continuing the incoming traceparent +
internal work span, service.name=meridian-api, exported to :4318.
