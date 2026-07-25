<div align="center">

<img src="assets/brand/logo-1200.png" alt="GLASSPANE — Real User Monitoring and session traces for SigNoz" width="420">

# GLASSPANE

**One script tag turns real user sessions into standards-clean OpenTelemetry for SigNoz — the frontend category it's missing.**

**9.89 KB** gz (gate ≤ 15) · **92 offline tests** (83 SDK · 9 CLI) · **3 browser engines** live-verified · Web Vitals · sessions · errors · rage clicks · symbolicated stacks · **MIT**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178c6.svg)](packages/browser)
[![Last commit](https://img.shields.io/github/last-commit/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane/commits)
[![Repo size](https://img.shields.io/github/repo-size/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane)

[See it work](#see-it-work) · [Why GLASSPANE](#why-glasspane) · [Quickstart](#quickstart) · [The 15-minute tour](#the-15-minute-tour) · [Symbolication](#symbolication) · [Architecture](#architecture) · [Privacy](#privacy--discipline) · [Status](#honest-status) · [Learn](#learn)

</div>

## See it work

One script tag, and a real user's click stitches straight through to the backend query it caused — while a wall of minified JavaScript turns back into source. This is a browser RUM SDK, so here is the RUM, on real SigNoz:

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

New here? The tour below walks the whole demo end to end, with the expected output at every step.

## The 15-minute tour

From an empty directory to the flagship proof — a minified `TypeError` turning back into
`renderItems (src/cartlist.js:7:22)` — with **no observability backend required**. Steps 1–7 run
entirely offline; step 8 is the optional SigNoz finale. Every expected output below is copied from a
real run of these exact commands.

**1. Clone and install** — Node ≥ 18 (Go ≥ 1.24 for step 6). No Docker, no account, no keys.

```bash
git clone https://github.com/vinayaksonthalia/glasspane && cd glasspane
npm install
```

**2. Prove the repo is green before trusting a word of this README.**

```bash
bash scripts/verify.sh    # typecheck · 92 unit tests · size gate · Go golden tests · dashboards JSON · demo boot smoke
npm run size
```

Expected: `verify.sh` ends in `== ALL GREEN ==`; `npm run size` prints `Size limit: 15 kB` and
`Size: 9.89 kB with all dependencies, minified and gzipped`.

**3. Boot the demo shop** (Meridian, a real storefront with deliberate faults).

```bash
npm run demo              # → http://localhost:3333
```

Expected: `Meridian demo webshop → http://localhost:3333`, in console-exporter mode — zero infra.

**4. Watch your own clicks become OpenTelemetry.** Open <http://localhost:3333>, open DevTools →
Console, then browse: filter a category, add something to the cart, run a search. Expected (the
objects expand into real OTLP payloads):

```
[glasspane] initialized {session: 6680bbd0-…, route: /}
[glasspane] /v1/traces  (2 events) {resourceSpans: […]}   → page.load, HTTP GET
[glasspane] /v1/metrics (4 events) {resourceMetrics: […]} → browser.sessions.count,
                                                             browser.web_vitals.ttfb / .fcp / .lcp
```

Every span carries `session.id` + `user.pseudo_id`; every fetch span injected a W3C `traceparent`.

**5. Break the cart — meet the minified wall.** Click **Break the cart (demo fault)** in the demo
card. Expected: a `/v1/logs` batch, `severityText: ERROR`, `exception.type: TypeError`, and a stack
that tells you nothing:

```
TypeError: e.map is not a function
    at L (http://localhost:3333/dist/shop.min.js:1:29)
    at P (http://localhost:3333/dist/shop.min.js:1:222)
```

(The one-letter names are whatever the minifier assigned that build — which is the entire problem.)

**6. Symbolicate it — the flagship.** In two more terminals:

```bash
(cd services/symbolicator && GLASSPANE_UPSTREAM_OTLP=- go run .)   # "-" prints instead of forwarding: no SigNoz needed
node packages/cli/bin/glasspane.js sourcemap upload \
  --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

Expected: `✓ uploaded 1 sourcemap(s) for meridian-web@1.4.2`. Now reload the shop as
<http://localhost:3333/?otlp=1&sym=1> (error logs route through the symbolicator on `:4319`) and hit
**Break the cart** again. The symbolicator terminal prints the re-emitted record:

```
"stack.symbolicated": true
"exception.stacktrace.symbolicated":
    TypeError: e.map is not a function
        at renderItems (src/cartlist.js:7:22)
        at breakCart (src/cartlist.js:15:10)
        at HTMLButtonElement.<anonymous> (src/shop.js:301:68)
```

That is [SigNoz #5494](https://github.com/SigNoz/signoz/issues/5494) answered: a readable stack as
*queryable* telemetry, the minified original preserved beside it, grouped by `error.group_id`. With
no SigNoz on `:4318`, the traces have nowhere to land and the SDK says so once, plainly:
`[glasspane] dropped 1 event after retries — http://localhost:4318/v1/traces is unreachable…`.

**7. Rage-click.** Click **Track my order** 4× fast. Expected: one `/v1/traces` batch holding
`order.track_open` (a custom `Glasspane.track()` span) plus `user.interaction` spans carrying
`interaction.target: "button#dead-button"` with `interaction.rage_click: true` and
`interaction.dead_click: true`.

**8. Optional finale — the same session on real SigNoz.** With self-hosted SigNoz running and your
page origin allowed on its OTLP HTTP receiver:

```bash
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator &
bash dashboards/import.sh                        # dashboards + alert rules
open "http://localhost:3333/?otlp=1&sym=1"
```

Click a product, then **Checkout** (a deliberate 2.5 s endpoint). In SigNoz the trace reads
`user.click` → `HTTP POST` → `POST /api/checkout` → `checkout.process` under one trace_id — finger to
database, the waterfall at the top of this README — the error log arrives already symbolicated, and
pasting your `session.id` into the Session Timeline viewer replays the whole journey.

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
