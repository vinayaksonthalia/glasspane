<div align="center">

<img src="assets/brand/logo-1200.png" alt="GLASSPANE" width="420">

# GLASSPANE — Real User Monitoring & Session Traces for SigNoz

**One script tag, from finger to database — the frontend category SigNoz is missing.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)
![Go](https://img.shields.io/badge/Go-1.24+-00add8.svg)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)

<img src="assets/illustrations/01-one-trace-whole-story.png" alt="One trace_id from a browser click to the backend SQL it caused" width="760">

</div>

> **One script tag, from finger to database.** GLASSPANE turns real user sessions into
> standards-clean OpenTelemetry: Web Vitals as metrics, sessions as traces stitched
> end-to-end into your backend traces, JS errors symbolicated through sourcemaps into
> readable stacks — packaged and dashboarded for SigNoz. It gives SigNoz the category it
> is missing entirely: **the frontend**.

It is the maximal read of "observe anything": not one more backend-shaped source, but the
whole missing RUM category — and a direct answer to SigNoz's top-upvoted issue **#5494
(frontend sourcemap support in exceptions)**.

## The story

A frontend error used to be a dead end — a wall of minified garbage. One script tag
later, the same bug reads like English and the whole session is yours to replay.

<p align="center">
  <img src="assets/illustrations/05-the-story.png" alt="Four panels: (1) frustrated at a minified 't.map is not a function' stack trace; (2) drop in one glasspane.js script tag; (3) the same error is now readable renderItems (cartlist.js:7:22) with the click to backend trace stitched whole; (4) replay the whole user session, confident." width="900">
</p>

## What & why

Every competitor (Datadog RUM, Grafana Faro, Sentry, New Relic Browser) has a browser
story; SigNoz's telemetry starts at the load balancer. GLASSPANE bridges that with:

- **`@glasspane/browser`** — a ≤15 KB gz (size-gated in `scripts/verify.sh`; a ready
  GitHub Actions workflow ships in `.github/workflows/`; currently **9.89 KB**) TypeScript SDK:
  Web Vitals → OTLP metrics; `session.id` + `user.pseudo_id` on every signal; fetch/XHR
  spans that inject W3C `traceparent` so the **browser span roots the backend trace**
  (one `trace_id`: click → fetch → service → SQL); `onerror`/`unhandledrejection` → OTel
  logs with full stacks; SPA route spans; rage/dead clicks; PII scrubbing **on by default**;
  batching + `sendBeacon` on unload; rate caps, sampling, DNT/consent, kill switch.
- **Symbolicator** (Go) + **`glasspane sourcemap upload`** CLI — sourcemaps keyed by
  `(service.name, service.version)`; error logs are re-emitted with
  `stack.symbolicated=true` and readable frames as *queryable telemetry*
  (`t.map is not a function` → `renderItems (src/cartlist.js:7:22)`), grouped by
  `error.group_id`.
- **Dashboard pack + alerts** — importable SigNoz JSON (Web Vitals / Errors / Sessions)
  and seedable alert rules (INP regression, error spike, LCP).
- **Meridian demo webshop** — one command, works with zero infra (console exporter
  fallback), with documented faults for the demo.
- **Session Timeline viewer** — enter a `session.id`, see the whole journey assembled
  across traces via `query_range` v5, deep-linking back into SigNoz.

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

## Quickstart

Prerequisites: Node ≥ 18, and — for the symbolicator service — **Go ≥ 1.24**.

```bash
npm install                      # workspace deps
npm run build                    # SDK (ESM + IIFE) + CLI
npm test                         # 92 unit tests (83 SDK + 9 CLI, offline; +3 viewer tests via verify.sh)
npm run size                     # bundle-size gate (≤15 KB gz)
(cd services/symbolicator && go test ./...)   # golden symbolication tests
npm run demo                     # Meridian webshop → http://localhost:3333
```

Instrument any app (zero build step in *your* app — the SDK itself is not on npm yet,
so build it from source once as above, then copy/serve
`packages/browser/dist/glasspane.iife.js` next to your pages):

```html
<script src="/glasspane.iife.js"
        data-endpoint="http://localhost:4318" data-app="webshop" data-release="1.4.2"></script>
```

`npx glasspane init` prints this snippet. (`npm i @glasspane/browser` / the unpkg URL
become real once the packages are published.)

### SigNoz Cloud

GLASSPANE works with SigNoz Cloud too — point it at your region's OTLP/HTTP ingestion
endpoint and pass the ingestion key as a header. This needs the programmatic entry point,
because the OTLP posts must carry a `signoz-ingestion-key` header:

```js
Glasspane.init({
  app: "webshop",
  endpoint: "https://ingest.<region>.signoz.cloud",   // your Cloud region's OTLP/HTTP endpoint
  headers: { "signoz-ingestion-key": "<your-ingestion-key>" },
});
```

`endpoint` and `headers` are the config fields the SDK reads (`packages/browser/src/config.ts`).
**Honest limitation:** the zero-build `<script>`-tag path has no `data-` attribute for custom
headers, so Cloud ingestion (which requires the key header) must use the `Glasspane.init({…})`
call above rather than the script tag.

With SigNoz running locally (UI :8080, OTLP :4318 — CORS must allow your page origin on
the collector's OTLP HTTP receiver, `receivers.otlp.protocols.http.cors.allowed_origins`):

```bash
open http://localhost:3333/?otlp=1          # demo shop ships telemetry to SigNoz
bash dashboards/import.sh                   # import dashboards + seed alerts
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator &
npx glasspane sourcemap upload --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

## The demo script

1. `npm run demo` → click around Meridian; watch OTLP batches in the console (offline mode).
2. `?otlp=1` → same signals land in SigNoz; fetch spans carry `traceparent`, so an
   OTel-instrumented backend continues the browser-rooted trace (the demo server echoes
   the header to prove it arrived).
3. **Break the cart** → minified `TypeError` becomes an ERROR log; after
   `glasspane sourcemap upload`, the symbolicator re-emits it with readable frames.
4. **Checkout** → deliberate 2.5 s endpoint; the slow fetch span shows where time went.
5. **Track my order** (does nothing, on purpose) → rage/dead click spans.
6. Import `dashboards/*.json`; open the Session Timeline viewer with your `session.id`.

## Privacy & discipline (the boring parts, done properly)

- **No input values are ever captured.** Emails, JWTs, bearer tokens, token-ish query
  params and 7+ digit runs are redacted from URLs/messages/stacks by default (allowlist model).
- DNT honored; `Glasspane.setConsent(false)` halts emission; `?glasspane=off` kill switch.
- **Cardinality:** `session.id`/`user.pseudo_id` go on spans, logs and counters — a hard
  guard rejects them on histograms; routes are templated (`/order/123` → `/order/:id`)
  before becoming labels.
- Caps: 1000 events/min/session + 5000/session ceiling; bounded drop-oldest queue;
  `sampleRate` for production.

## Honest status

| Piece | Status |
|---|---|
| SDK core (vitals, sessions, stitching, errors, privacy, caps, beacon) | ✅ **LIVE-verified** on real SigNoz + 83 SDK unit tests. NEW: interaction tracing (a click ROOTS the stitched trace), `logsEndpoint` symbolicator routing, `Glasspane.setFlags()` feature-flag context |
| The stitched trace (click → fetch → backend → work, one trace_id) | ✅ **LIVE** — see assets/live-e2e-m2-stitched-trace.md + the waterfall screenshot |
| SPA routes, rage/dead clicks | ✅ **LIVE-verified** (route templating `/order/:id`; rage burst → 1 rage + 6 dead spans) |
| Symbolicator + CLI | ✅ golden tests + **LIVE**: real sourcemap upload → `stack.symbolicated=true`, readable frames in SigNoz (before/after screenshots) |
| Dashboards + alerts | ✅ imported LIVE via APIs (rules at /api/v2/rules), panels verified on real traffic; incl. rage-heatmap, broken-stitch detector, flag-combo and symbolication-gap panels |
| Trace funnel on RUM spans | ✅ LIVE — click→fetch→backend funnel with real drop-off numbers |
| Demo webshop | ✅ one command, zero infra; premium storefront pass (8 products, SVG art, cart totals, search, responsive) — all faults and hooks intact |
| Session Timeline viewer | ✅ rebuilt per design system + LIVE against real sessions; key-holding proxy server |
| Cross-project | ✅ GLASSPANE error-spike alert → ARGUS autonomously confirmed the `.map()`-on-non-array hypothesis at 55% confidence, self-flagged below its 75% human-review threshold — the honesty system working as designed (assets/e6-…md) |
| Playwright cross-browser (Chromium · Firefox · WebKit) | ✅ **LIVE-verified** on all three engines — every core RUM feature identical, plus symbolication across the V8/SpiderMonkey/JSC stack formats (assets/live-crossbrowser-verification.md). Chromium-only caveat: **CLS + long-task/LoAF attribution** (the `layout-shift`/`longtask` `PerformanceObserver` entry types don't exist in Firefox/WebKit — the SDK feature-detects and degrades gracefully, no errors). Dedicated load/stress suites remain deferred |
| Foundry casting for the full stack | ❌ deferred; local SigNoz assumed. (Foundry is SigNoz's official deployment tool — [github.com/SigNoz/foundry](https://github.com/SigNoz/foundry); `foundryctl cast` applies a *casting*, its config.) |

Packages: [packages/browser](./packages/browser/README.md) ·
[packages/cli](./packages/cli/README.md) ·
[services/symbolicator](./services/symbolicator/README.md) ·
[dashboards](./dashboards/README.md) ·
[apps/demo-webshop](./apps/demo-webshop/README.md) ·
[apps/session-timeline](./apps/session-timeline/README.md)

## Compatibility & uninstall

**Compatibility:** live-verified against **self-hosted SigNoz v0.132.2**; also works with SigNoz
Cloud via the programmatic `init()` above.

**Uninstall:** remove the `<script>` tag (or the `Glasspane.init(...)` call) from your pages;
the SDK stops emitting immediately with no residue. To clean up the SigNoz side, delete the
imported GLASSPANE dashboards and alert rules (the Web Vitals / Errors / Sessions dashboards and
the INP/error-spike/LCP rules seeded by `dashboards/import.sh`), and stop the symbolicator service.

## Learn

A full teaching curriculum lives in [`learning/`](learning/README.md) — the big
picture, how the browser-to-database pipeline works, a SigNoz API deep-dive (CORS,
the histogramQuantile UDF bug, dashboard schema drift), the tech stack and
trade-offs, an FAQ (with honest limits and a glossary), the design rationale,
and a bug-hunt diary. Start at [`learning/README.md`](learning/README.md).

## A note on how this was built

AI coding assistants were used during development. The SDK, Go symbolicator, dashboards,
and demo are original work, and every live claim in this README is backed by evidence
under [`assets/`](assets/).
