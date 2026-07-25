<div align="center">

<img src="assets/brand/logo-1200.png" alt="GLASSPANE — Real User Monitoring and session traces for SigNoz" width="420">

# GLASSPANE

**One script tag turns real user sessions into standards-clean OpenTelemetry for SigNoz — the frontend category it's missing.**

**9.89 KB** gz (gate ≤ 15) · **92 offline tests** (83 SDK · 9 CLI) · **3 browser engines** live-verified · Web Vitals · sessions · errors · rage clicks · symbolicated stacks · **MIT**

▶ **Watch it work (3:36):** https://youtu.be/f_IzsjmIAgs

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178c6.svg)](packages/browser)
[![Last commit](https://img.shields.io/github/last-commit/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane/commits)
[![Repo size](https://img.shields.io/github/repo-size/vinayaksonthalia/glasspane.svg)](https://github.com/vinayaksonthalia/glasspane)

[**Try it live**](https://glasspane-rum.vercel.app) · [See it work](#see-it-work) · [Why GLASSPANE](#why-glasspane) · [Quickstart](#quickstart) · [The 15-minute tour](#the-15-minute-tour) · [Architecture](#architecture) · [Privacy](#privacy--discipline) · [Status](#honest-status) · [Compatibility](#compatibility-signoz-cloud--uninstall) · [Learn](#learn)

</div>

## See it work

**[Try it live → glasspane-rum.vercel.app](https://glasspane-rum.vercel.app)** — the SDK is running on that page. Break the cart and the minified frame comes back as `renderItems (src/cartlist.js:7:22)`, symbolicated in flight by the Go service ([how it was verified](assets/live-symbolication-public.md)).

A real user's click stitches through to the backend query it caused, and a wall of minified JavaScript turns back into source. Live on self-hosted SigNoz:

**One trace_id: finger to database.**

[<img src="assets/screenshots/m2-01-stitched-trace-click-to-backend.png" alt="A SigNoz trace waterfall: user.click (meridian-web, browser) → HTTP POST → POST /api/checkout (meridian-api, backend) → checkout.process, all under one trace_id." width="100%">](assets/screenshots/m2-01-stitched-trace-click-to-backend.png)

A browser `user.click` roots the trace; the injected `traceparent` continues it into `meridian-api`. Evidence: [`live-e2e-m2-stitched-trace.md`](assets/live-e2e-m2-stitched-trace.md).

**A wall of minified garbage, turned back into source.**

[<img src="assets/screenshots/m3-02-symbolicated-log-detail.png" alt="A SigNoz error log detail: the minified stack (shop.min.js:1:1042) alongside exception.stacktrace.symbolicated with readable frames like renderItems (src/cartlist.js:7:22)." width="100%">](assets/screenshots/m3-02-symbolicated-log-detail.png)

`t.map is not a function` at `shop.min.js:1:1042` was a dead end ([before shot](assets/screenshots/m3-03-minified-log-before.png)). The same log now carries `exception.stacktrace.symbolicated` — `renderItems (src/cartlist.js:7:22)` — as queryable telemetry, the minified original preserved beside it. Evidence: [`live-symbolication-m3.md`](assets/live-symbolication-m3.md).

## Why GLASSPANE

Datadog RUM, Grafana Faro, Sentry and New Relic Browser all have a browser story; SigNoz's telemetry starts at the load balancer, so a frontend error is a dead end. GLASSPANE bridges that gap and answers SigNoz's top-upvoted issue **[#5494](https://github.com/SigNoz/signoz/issues/5494) — frontend sourcemap support in exceptions**.

- **`@glasspane/browser`** — the size-gated TypeScript SDK: Web Vitals → OTLP metrics; `session.id` + `user.pseudo_id` on every signal; fetch/XHR spans that inject a W3C `traceparent` so the **browser span roots the backend trace**; `onerror`/`unhandledrejection` → OTel logs with full stacks; SPA route spans; rage/dead clicks; PII scrubbing **on by default**; batching, `sendBeacon` on unload, rate caps, sampling, DNT/consent, kill switch.
- **Symbolicator (Go) + `glasspane sourcemap upload`** — sourcemaps keyed by `(service.name, service.version)`; error logs re-emitted with `stack.symbolicated=true` and readable frames as *queryable telemetry*, grouped by `error.group_id`.
- **Dashboard pack + alerts** — importable SigNoz JSON (Web Vitals / Errors / Sessions) and seedable rules (INP regression, error spike, LCP).
- **Session Timeline viewer** — enter a `session.id`, see the whole journey assembled across traces via `query_range` v5, deep-linking back into SigNoz.
- **Meridian demo webshop** — one command, zero infra (console-exporter fallback), with documented faults for the demo.

## The story

<p align="center">
  <img src="assets/illustrations/05-the-story.png" alt="Four panels: (1) frustrated at a minified 't.map is not a function' stack; (2) drop in one glasspane.js script tag; (3) the same error now reads renderItems (cartlist.js:7:22), stitched whole to the backend trace; (4) replay the whole user session, confident." width="900">
</p>

## Quickstart

Node ≥ 18; Go ≥ 1.24 for the symbolicator.

```bash
npm install                                   # workspace deps
npm run build                                 # SDK (ESM + IIFE) + CLI
npm test                                      # unit tests, offline
npm run size                                  # bundle-size gate
(cd services/symbolicator && go test ./...)   # golden symbolication tests
npm run demo                                  # Meridian webshop → http://localhost:3333
```

Instrument your own app with no build step: serve `packages/browser/dist/glasspane.iife.js` next to your pages and add

```html
<script src="/glasspane.iife.js"
        data-endpoint="http://localhost:4318" data-app="webshop" data-release="1.4.2"></script>
```

(`node packages/cli/bin/glasspane.js init` prints this snippet; it becomes `npx glasspane init` once the CLI is published.)

### Send to a live SigNoz

```bash
open http://localhost:3333/?otlp=1          # demo shop ships telemetry to SigNoz
bash dashboards/import.sh                   # import dashboards + seed alerts
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator &
node packages/cli/bin/glasspane.js sourcemap upload \
  --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

Browsers preflight OTLP posts, so SigNoz's collector must allow your page origin on its OTLP HTTP receiver (`receivers.otlp.protocols.http.cors.allowed_origins`) — exact config in [DOCS.md](./DOCS.md).

## The 15-minute tour

From an empty directory to the flagship proof, with **no observability backend required**: steps 1–7 run entirely offline, step 8 is the optional SigNoz finale. Every expected output is copied from a real run.

**1. Clone and install.**

```bash
git clone https://github.com/vinayaksonthalia/glasspane && cd glasspane && npm install
```

**2. Prove the repo is green before trusting this README.**

```bash
bash scripts/verify.sh   # typecheck · unit tests · size gate · Go golden tests · dashboards JSON · demo boot
```

Expected: `== ALL GREEN ==`.

**3. Boot the demo shop** — Meridian, a real storefront with deliberate faults.

```bash
npm run demo              # → http://localhost:3333
```

Expected: `Meridian demo webshop → http://localhost:3333`, in console-exporter mode.

**4. Watch your clicks become OpenTelemetry.** Open <http://localhost:3333> with DevTools → Console, then filter a category, add to cart, search. Expected — objects that expand into real OTLP payloads:

```
[glasspane] initialized {session: 6680bbd0-…, route: /}
[glasspane] /v1/traces  (2 events) {resourceSpans: […]}   → page.load, HTTP GET
[glasspane] /v1/metrics (4 events) {resourceMetrics: […]} → browser.sessions.count,
                                                             browser.web_vitals.ttfb / .fcp / .lcp
```

**5. Break the cart — meet the minified wall.** Click **Break the cart (demo fault)**. Expected: a `/v1/logs` batch, `severityText: ERROR`, `exception.type: TypeError`, and a stack that tells you nothing:

```
TypeError: e.map is not a function
    at L (http://localhost:3333/dist/shop.min.js:1:29)
    at P (http://localhost:3333/dist/shop.min.js:1:222)
```

**6. Symbolicate it — the flagship.** In two more terminals:

```bash
(cd services/symbolicator && GLASSPANE_UPSTREAM_OTLP=- go run .)   # "-" prints instead of forwarding
node packages/cli/bin/glasspane.js sourcemap upload \
  --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

Expected: `✓ uploaded 1 sourcemap(s) for meridian-web@1.4.2`. Reload as <http://localhost:3333/?otlp=1&sym=1> (error logs route through the symbolicator on `:4319`) and hit **Break the cart** again. The symbolicator terminal prints the re-emitted record:

```
"stack.symbolicated": true
"exception.stacktrace.symbolicated":
    TypeError: e.map is not a function
        at renderItems (src/cartlist.js:7:22)
        at breakCart (src/cartlist.js:15:10)
        at HTMLButtonElement.<anonymous> (src/shop.js:301:68)
```

That is issue #5494 answered — a readable stack as *queryable* telemetry, the minified original preserved beside it.

**7. Rage-click.** Click **Track my order** 4× fast. Expected: one `/v1/traces` batch holding `order.track_open` (a custom `Glasspane.track()` span) plus `user.interaction` spans with `interaction.rage_click: true` and `interaction.dead_click: true`.

**8. Optional finale — the same session on real SigNoz.** With SigNoz running and your page origin allowed on its OTLP receiver:

```bash
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator &
bash dashboards/import.sh
open "http://localhost:3333/?otlp=1&sym=1"
```

Click a product, then **Checkout** (a deliberate 2.5 s endpoint). Expected: the trace waterfall at the top of this README, an error log that arrives already symbolicated, and your `session.id` replaying the whole journey in the Session Timeline viewer.

## Architecture

One action in a browser becomes OpenTelemetry, batched to a collector, stored by SigNoz. The dotted branch is the symbolicator loop: an error leaves the browser with a minified stack and comes back readable.

```mermaid
flowchart TD
  U["A real user<br/>click · route change · slow fetch · JS error"]

  subgraph SDK["@glasspane/browser — 9.89 kB gzipped, hard gate ≤ 15 kB"]
    V["Web Vitals<br/>LCP · INP · CLS · TTFB"]
    S["Session &amp; route spans<br/>session.id · user.pseudo_id"]
    F["fetch / XHR spans<br/>inject W3C traceparent"]
    E["Errors<br/>onerror · unhandledrejection"]
    R["Rage &amp; dead clicks"]
  end

  U --> SDK
  SDK --> B["Batcher<br/>PII scrub · rate caps · sendBeacon on unload"]
  B -->|"OTLP/HTTP :4318"| C["OTel collector"]
  C --> SN["SigNoz / ClickHouse<br/>traces · logs · metrics"]

  E -.->|"minified stack"| SY["Symbolicator (Go)"]
  CI["CI — glasspane sourcemap upload"] --> MS[("Sourcemap store<br/>keyed service.name + service.version")]
  MS --> SY
  SY -.->|"readable frame — renderItems (src/cartlist.js:7:22)"| SN
```

`traceparent` is why the browser span roots the backend trace rather than sitting beside it. Dashboards and alerts are importable JSON against SigNoz's own APIs, and the Session Timeline viewer reads a `session.id` back out through `query_range` v5.

Full detail: [DOCS.md](./DOCS.md).

## Privacy & discipline

- **No input values are ever captured.** Emails, JWTs, bearer tokens, token-ish query params and 7+ digit runs are redacted from URLs, messages and stacks by default (allowlist model).
- **Consent respected.** DNT honored; `Glasspane.setConsent(false)` halts emission; `?glasspane=off` kill switch.
- **Cardinality guarded.** Session and user ids go on spans and logs only — a hard guard rejects them on *every* metric instrument; routes are templated (`/order/123` → `/order/:id`) before becoming labels.
- **Bounded.** 1000 events/min/session + 5000/session ceiling; drop-oldest queue; `sampleRate` for production.

## Honest status

| Piece | Status |
|---|---|
| SDK core (vitals, sessions, stitching, errors, privacy, caps, beacon) | ✅ **Live-verified** on real SigNoz, incl. interaction tracing and feature-flag context |
| Stitched trace (click → fetch → backend → work, one trace_id) | ✅ **Live** — [evidence](assets/live-e2e-m2-stitched-trace.md) |
| SPA routes, rage/dead clicks | ✅ **Live-verified** (route templating; rage burst → 1 rage + 6 dead spans) |
| Symbolicator + CLI | ✅ golden tests + **Live**: real upload → `stack.symbolicated=true` ([evidence](assets/live-symbolication-m3.md)) |
| Dashboards + alerts | ✅ imported **Live** via APIs; panels verified on real traffic ([Web Vitals](assets/screenshots/m4-01-dashboard-web-vitals.png), errors, sessions, rage-heatmap, broken-stitch, symbolication-gap) |
| Trace funnel on RUM spans | ✅ **Live** — click→fetch→backend funnel with real drop-off numbers |
| Session Timeline viewer | ✅ **Live** against real sessions; key-holding proxy; deep-linkable `/#<session.id>` ([evidence](assets/live-refinement-m8.md)) |
| Demo webshop | ✅ one command, zero infra; 8 products, cart, search, responsive, WCAG-AA contrast ([evidence](assets/live-refinement-m8.md)) |
| Cross-project (ARGUS) | ✅ GLASSPANE error-spike alert → ARGUS confirmed the `.map()`-on-non-array hypothesis at 55%, self-flagged below its 75% threshold ([evidence](assets/e6-argus-rca-of-glasspane-incident-inv-0d3daf4f0f.md)) |
| Cross-browser: Chromium · Firefox · WebKit | ✅ **Live-verified** on all three engines ([evidence](assets/live-crossbrowser-verification.md)). Caveat: CLS + long-task attribution are **Chromium-only** — those PerformanceObserver entry types don't exist in Firefox/WebKit, so the SDK feature-detects and degrades gracefully. Load/stress deferred |
| npm publish of the SDK packages | ❌ not yet — build from source as in Quickstart; `npm i @glasspane/browser` and the unpkg URL go live once published |
| Foundry casting for the full stack | ❌ deferred; local SigNoz assumed |

Per-engine feature matrix and `supportedEntryTypes` ground truth: [DOCS.md](./DOCS.md).

Packages: [browser](./packages/browser/README.md) · [cli](./packages/cli/README.md) · [symbolicator](./services/symbolicator/README.md) · [dashboards](./dashboards/README.md) · [demo-webshop](./apps/demo-webshop/README.md) · [session-timeline](./apps/session-timeline/README.md)

## Compatibility, SigNoz Cloud & uninstall

Live-verified against **self-hosted SigNoz v0.132.2**. Cloud ingestion needs a `signoz-ingestion-key` header, which the zero-build `<script>` tag can't carry — use the programmatic entry point:

```js
Glasspane.init({
  app: "webshop",
  endpoint: "https://ingest.<region>.signoz.cloud",
  headers: { "signoz-ingestion-key": "<your-ingestion-key>" },
});
```

**Uninstall:** remove the `<script>` tag or `Glasspane.init(...)` call — the SDK stops emitting immediately, no residue. On the SigNoz side, delete the imported dashboards and alert rules, and stop the symbolicator.

## Learn

A teaching curriculum lives in [`learning/`](learning/README.md): the big picture, the browser-to-database pipeline, a SigNoz API deep-dive (CORS, the `histogramQuantile` UDF bug, schema drift), the tech stack and its trade-offs, an FAQ with a glossary, the design rationale, and a bug-hunt diary.

Released under the [MIT License](LICENSE).

---

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## AI disclosure

AI coding assistants were used during development. The SDK, Go symbolicator, dashboards, and demo are original work, and every live claim in this README is backed by evidence under [`assets/`](assets/).

<div align="center"><sub>Built for the SigNoz observability ecosystem · give SigNoz the frontend.</sub></div>
