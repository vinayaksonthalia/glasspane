<div align="center">

<img src="assets/brand/logo-1200.png" alt="GLASSPANE — Real User Monitoring and session traces for SigNoz" width="420">

# GLASSPANE

**One script tag turns real user sessions into standards-clean OpenTelemetry for SigNoz — the frontend category it's missing.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178c6.svg)](packages/browser)
[![Last commit](https://img.shields.io/github/last-commit/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane/commits)
[![Repo size](https://img.shields.io/github/repo-size/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane)

[See it work](#see-it-work) · [Why GLASSPANE](#why-glasspane) · [Quickstart](#quickstart) · [Symbolication](#symbolication) · [Architecture](#architecture) · [Privacy](#privacy--discipline) · [Status](#honest-status) · [Learn](#learn)

</div>

## See it work

A `≤15 KB` gzipped SDK (currently **9.89 KB**) that captures Web Vitals, sessions, errors, and rage clicks — and stitches a browser click straight through to the backend SQL it caused. This is a browser RUM SDK, so here is the RUM, on real SigNoz:

| One trace_id: finger to database | Minified garbage → readable source |
|---|---|
| [<img src="assets/screenshots/m2-01-stitched-trace-click-to-backend.png" alt="A SigNoz trace waterfall: user.click (meridian-web, browser) → HTTP POST → POST /api/checkout (meridian-api, backend) → checkout.process, all under one trace_id." width="100%">](assets/screenshots/m2-01-stitched-trace-click-to-backend.png) | [<img src="assets/screenshots/m3-02-symbolicated-log-detail.png" alt="A SigNoz error log detail: the minified stack (shop.min.js:1:1042) alongside exception.stacktrace.symbolicated with readable frames like renderItems (src/cartlist.js:7:22)." width="100%">](assets/screenshots/m3-02-symbolicated-log-detail.png) |
| A browser `user.click` roots the trace; the injected `traceparent` continues it into `meridian-api`. | `t.map is not a function` re-emitted as queryable telemetry: `renderItems (src/cartlist.js:7:22)`. (The one-letter name is whatever the minifier assigned that build — which is exactly the point.) |

*Both shots are live against self-hosted SigNoz — evidence in [`assets/live-e2e-m2-stitched-trace.md`](assets/live-e2e-m2-stitched-trace.md) and [`assets/live-symbolication-m3.md`](assets/live-symbolication-m3.md).*

## Why GLASSPANE

Every competitor (Datadog RUM, Grafana Faro, Sentry, New Relic Browser) has a browser story; SigNoz's telemetry starts at the load balancer. A frontend error there is a dead end — a wall of minified garbage. GLASSPANE bridges that gap with one script tag, and is a direct answer to SigNoz's top-upvoted issue **[#5494](https://github.com/SigNoz/signoz/issues/5494) (frontend sourcemap support in exceptions)**.

- **`@glasspane/browser`** — a `≤15 KB` gz TypeScript SDK (size-gated in CI): Web Vitals → OTLP metrics; `session.id` + `user.pseudo_id` on every signal; fetch/XHR spans that inject W3C `traceparent` so the **browser span roots the backend trace**; `onerror`/`unhandledrejection` → OTel logs with full stacks; SPA route spans; rage/dead clicks; PII scrubbing **on by default**; batching, `sendBeacon` on unload, rate caps, sampling, DNT/consent, kill switch.
- **Symbolicator (Go) + `glasspane sourcemap upload`** — sourcemaps keyed by `(service.name, service.version)`; error logs re-emitted with `stack.symbolicated=true` and readable frames as *queryable telemetry*, grouped by `error.group_id`.
- **Dashboard pack + alerts** — importable SigNoz JSON (Web Vitals / Errors / Sessions) and seedable rules (INP regression, error spike, LCP).
- **Session Timeline viewer** — enter a `session.id`, see the whole journey assembled across traces via `query_range` v5, deep-linking back into SigNoz.
- **Meridian demo webshop** — one command, zero infra (console-exporter fallback), with documented faults for the demo.

## The story

A frontend error used to be a dead end. One script tag later, the same bug reads like English and the whole session is yours to replay.

<p align="center">
  <img src="assets/illustrations/05-the-story.png" alt="Four panels: (1) frustrated at a minified 't.map is not a function' stack; (2) drop in one glasspane.js script tag; (3) the same error now reads renderItems (cartlist.js:7:22), stitched whole to the backend trace; (4) replay the whole user session, confident." width="900">
</p>

## Quickstart

Prerequisites: Node ≥ 18, and — for the symbolicator service — Go ≥ 1.24.

```bash
npm install                                   # workspace deps
npm run build                                 # SDK (ESM + IIFE) + CLI
npm test                                       # 92 unit tests (83 SDK + 9 CLI, offline)
npm run size                                   # bundle-size gate (≤15 KB gz)
(cd services/symbolicator && go test ./...)   # golden symbolication tests
npm run demo                                   # Meridian webshop → http://localhost:3333
```

Instrument any app with zero build step in *your* app — serve `packages/browser/dist/glasspane.iife.js` next to your pages (`node packages/cli/bin/glasspane.js init` prints this snippet; it becomes `npx glasspane init` once the CLI is published):

```html
<script src="/glasspane.iife.js"
        data-endpoint="http://localhost:4318" data-app="webshop" data-release="1.4.2"></script>
```

### Send to a live SigNoz

```bash
open http://localhost:3333/?otlp=1          # demo shop ships telemetry to SigNoz
bash dashboards/import.sh                    # import dashboards + seed alerts
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator &
node packages/cli/bin/glasspane.js sourcemap upload --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

SigNoz's collector must allow your page origin on its OTLP HTTP receiver (`receivers.otlp.protocols.http.cors.allowed_origins`).

<details>
<summary><b>SigNoz Cloud (needs the programmatic entry point)</b></summary>

Cloud ingestion requires a `signoz-ingestion-key` header, which the zero-build `<script>` tag can't carry — use `Glasspane.init({…})`:

```js
Glasspane.init({
  app: "webshop",
  endpoint: "https://ingest.<region>.signoz.cloud",
  headers: { "signoz-ingestion-key": "<your-ingestion-key>" },
});
```
</details>

**The demo script:** `npm run demo` and click around Meridian (offline console mode) → `?otlp=1` sends the same signals to SigNoz, fetch spans carrying `traceparent` → **break the cart** for a symbolicated error → **checkout** hits a deliberate 2.5 s endpoint (slow-fetch span) → **track my order** does nothing on purpose (rage/dead clicks) → import `dashboards/*.json` and open the Session Timeline viewer with your `session.id`.

## Symbolication

Upload sourcemaps once; every matching error log is re-emitted with a readable stack as a new queryable attribute — the minified original is preserved beside it.

| Before — a wall of minified garbage | After — `exception.stacktrace.symbolicated` |
|---|---|
| [<img src="assets/screenshots/m3-03-minified-log-before.png" alt="Error log with only a minified stacktrace: shop.min.js:1:29, shop.min.js:1:181, shop.min.js:1:1042." width="100%">](assets/screenshots/m3-03-minified-log-before.png) | [<img src="assets/screenshots/m3-02-symbolicated-log-detail.png" alt="The same log after upload, now carrying a readable symbolicated stack: renderItems (src/cartlist.js:7:22), breakCart (src/cartlist.js:15:10)." width="100%">](assets/screenshots/m3-02-symbolicated-log-detail.png) |

## Architecture

```
 Browser ── @glasspane/browser (≤15KB gz) ──► OTLP/HTTP :4318 ──► SigNoz/ClickHouse
   │  vitals · sessions · traceparent-stitched fetch spans ·          ▲        │
   │  errors · rage clicks · PII scrub · sendBeacon                   │        │ query_range v5
   └── errors also counted as low-card metrics          symbolicated │        ▼
 CI ── glasspane sourcemap upload ──► Symbolicator (Go) ── logs ─────┘   Session Timeline
                                        (store keyed service+version)        viewer
 Dashboards/alerts JSON ──► SigNoz Dashboards & Rules APIs
```

Full detail: [DOCS.md](./DOCS.md).

## Privacy & discipline

The boring parts, done properly.

- **No input values are ever captured.** Emails, JWTs, bearer tokens, token-ish query params and 7+ digit runs are redacted from URLs/messages/stacks by default (allowlist model).
- **Consent respected.** DNT honored; `Glasspane.setConsent(false)` halts emission; `?glasspane=off` kill switch.
- **Cardinality guarded.** `session.id`/`user.pseudo_id` go on spans, logs and counters — a hard guard rejects them on histograms; routes are templated (`/order/123` → `/order/:id`) before becoming labels.
- **Bounded.** 1000 events/min/session + 5000/session ceiling; drop-oldest queue; `sampleRate` for production.

## Honest status

| Piece | Status |
|---|---|
| SDK core (vitals, sessions, stitching, errors, privacy, caps, beacon) | ✅ **Live-verified** on real SigNoz + 83 SDK unit tests, incl. interaction tracing (a click roots the stitched trace) and feature-flag context |
| Stitched trace (click → fetch → backend → work, one trace_id) | ✅ **Live** — [evidence](assets/live-e2e-m2-stitched-trace.md) + the waterfall above |
| SPA routes, rage/dead clicks | ✅ **Live-verified** (route templating `/order/:id`; rage burst → 1 rage + 6 dead spans) |
| Symbolicator + CLI | ✅ golden tests + **Live**: real upload → `stack.symbolicated=true`, [before/after above](assets/live-symbolication-m3.md) |
| Dashboards + alerts | ✅ imported **Live** via APIs; panels verified on real traffic ([Web Vitals](assets/screenshots/m4-01-dashboard-web-vitals.png), errors, sessions, rage-heatmap, broken-stitch, symbolication-gap) |
| Trace funnel on RUM spans | ✅ **Live** — click→fetch→backend funnel with real drop-off numbers |
| Session Timeline viewer | ✅ **Live** against real sessions; key-holding proxy server; deep-linkable (`/#<session.id>`) ([evidence](assets/live-refinement-m8.md)) |
| Demo webshop | ✅ one command, zero infra; 8 products, cart totals, search, responsive, WCAG-AA text contrast — all faults intact ([re-verified](assets/live-refinement-m8.md)) |
| Cross-project (ARGUS) | ✅ GLASSPANE error-spike alert → ARGUS confirmed the `.map()`-on-non-array hypothesis at 55%, self-flagged below its 75% threshold ([evidence](assets/e6-argus-rca-of-glasspane-incident-inv-0d3daf4f0f.md)) |
| Playwright cross-browser (Chromium · Firefox · WebKit) | ✅ **Live-verified** on all three engines ([evidence](assets/live-crossbrowser-verification.md)). Caveat: CLS + long-task attribution are Chromium-only (the entry types don't exist in Firefox/WebKit — the SDK feature-detects and degrades gracefully). Load/stress suites deferred |
| npm publish of the SDK packages | ❌ not yet — build from source as in Quickstart; `npm i @glasspane/browser` / the unpkg URL go live once published |
| Foundry casting for the full stack | ❌ deferred; local SigNoz assumed |

Packages: [browser](./packages/browser/README.md) · [cli](./packages/cli/README.md) · [symbolicator](./services/symbolicator/README.md) · [dashboards](./dashboards/README.md) · [demo-webshop](./apps/demo-webshop/README.md) · [session-timeline](./apps/session-timeline/README.md)

## Compatibility & uninstall

**Compatibility:** live-verified against **self-hosted SigNoz v0.132.2**; also works with SigNoz Cloud via the programmatic `init()` above.

**Uninstall:** remove the `<script>` tag (or `Glasspane.init(...)` call) — the SDK stops emitting immediately with no residue. To clean up the SigNoz side, delete the imported GLASSPANE dashboards and alert rules and stop the symbolicator service.

## Learn

A full teaching curriculum lives in [`learning/`](learning/README.md) — the big picture, how the browser-to-database pipeline works, a SigNoz API deep-dive (CORS, the histogramQuantile UDF bug, dashboard schema drift), the tech stack and trade-offs, an FAQ (with honest limits and a glossary), the design rationale, and a bug-hunt diary. Start at [`learning/README.md`](learning/README.md).

---

## AI disclosure

AI coding assistants were used during development. The SDK, Go symbolicator, dashboards, and demo are original work, and every live claim in this README is backed by evidence under [`assets/`](assets/).

<div align="center"><sub>Built for the SigNoz observability ecosystem · give SigNoz the frontend.</sub></div>
