# @glasspane/browser

Browser RUM SDK for SigNoz (or any OTel backend). Emits standards-clean OTLP/HTTP JSON —
no proprietary payloads, no OTel JS SDK bloat (**9.89 KB gz**, size-gated ≤15 KB in
`scripts/verify.sh`; CI workflow included in `.github/workflows/`).

> **Not on npm yet.** Build from source: `npm install && npm run build` at the repo
> root, then serve `packages/browser/dist/glasspane.iife.js` (or import
> `packages/browser/dist/index.js`). `npm i @glasspane/browser` becomes real once the
> package is published.

## Install

Script tag (zero build step):

```html
<script src="/glasspane.iife.js"
        data-endpoint="http://localhost:4318"
        data-app="webshop" data-release="1.4.2"
        data-logs-endpoint="http://localhost:4319"
        data-sample-rate="1" data-propagate="https://api.example.com"></script>
```

`data-logs-endpoint` (optional) routes only the LOG posts through the GLASSPANE
symbolicator so error stacks arrive in SigNoz already readable; traces/metrics still
go to `data-endpoint`.

npm:

```ts
import { Glasspane } from "@glasspane/browser";
Glasspane.init({
  endpoint: "http://localhost:4318",
  logsEndpoint: "http://localhost:4319", // optional: error logs via the symbolicator
  app: "webshop",
  release: process.env.GIT_SHA,          // sourcemap matching key
  propagateTraceHeaderCorsUrls: ["https://api.example.com"],
  sampleRate: 1.0,                        // see "Sampling honesty" below
});
```

No `endpoint` (or `exporter: "console"`) → batches are pretty-printed to the console;
everything works offline.

## What it emits

| Signal | Content |
|---|---|
| Metrics | `browser.web_vitals.{lcp,cls,inp,ttfb,fcp}` histograms with `page.route`, `device.type`, `connection.type`, `web_vital.rating`; `browser.sessions.count` / `browser.errors.count` counters |
| Traces | `page.load`, `HTTP GET/POST…` (fetch/XHR, CLIENT kind, W3C `traceparent` injected for allowed origins → browser span roots the backend trace), `route.change` (SPA), `user.interaction` (rage/dead clicks) |
| Logs | JS errors (severity ERROR) with `exception.type/message/stacktrace` — feed them through the GLASSPANE symbolicator for readable frames |

`session.id` (sessionStorage, 30-min idle rotation) and `user.pseudo_id` (random UUID,
never a fingerprint) ride on every span/log — **never on any metric label** (hard
cardinality guard on every instrument; count unique sessions with
`count_distinct(session.id)` over spans). Earlier releases allowed session ids on
counters — a live TELELENS cost scan caught the resulting one-series-per-session on
`browser.sessions.count` (F-024), and the guard was extended to counters.

> **Session scope is per browser tab** (sessionStorage): a user who opens your app in a
> second tab becomes a second session. This is a deliberate privacy-lean default (no
> localStorage identifier shared across tabs); cross-tab session continuity à la
> Faro/Amplitude (localStorage + idle timeout) is on the roadmap.

## API

- `Glasspane.init(config)` — idempotent; returns the agent or `null` (kill switch).
- `Glasspane.setConsent(false | true)` — consent hook; `false` halts all emission.
- `Glasspane.setFlags(["new-checkout","express-pay"])` — feature-flag context: the
  active flag set is stamped on every span/log as `feature_flags`, so flag-scoped
  error debugging works in SigNoz, e.g.
  `feature_flags CONTAINS 'new-checkout' AND feature_flags CONTAINS 'express-pay'`
  (find the bug that only fires when both flags are on).
- `Glasspane.flush()` / `Glasspane.shutdown()`
- `Glasspane.sessionId` — for deep-linking into the Session Timeline viewer.
- Kill switch: append `?glasspane=off` to any URL.

## Privacy (on by default)

Input values are never read, period. Emails, JWTs, bearer tokens, sensitive query params
(`token`, `key`, `password`, …) and 7+-digit runs are redacted from every string attribute
(allowlist via `scrubAllowlist`). DNT is honored (`respectDoNotTrack: false` to opt out).

## Sampling honesty

`sampleRate` defaults to **1.0** — right for a demo, expensive for production RUM. The
decision is made once per session (whole sessions in or out, so traces stay coherent).
Start at 0.1–0.3 for high-traffic apps; errors are cheap enough to keep at 1.0 by
splitting deployment into two inits if needed.

## Development

```bash
npm run build       # tsup: ESM + minified IIFE
npm test            # vitest + happy-dom, 83 tests, offline
npm run size        # size-limit gate (fails > 15 KB gz)
```

Deliberate design notes: hand-rolled thin OTLP JSON encoder instead of the OTel JS SDK
(size), single runtime dep `web-vitals`, delta-temporality single-observation histograms
with Google-threshold-aligned bounds, `requestIdleCallback` deferral, bounded drop-oldest
queue + capped retry + `sendBeacon` on `pagehide`.
