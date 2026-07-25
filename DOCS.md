# GLASSPANE — Try it yourself

Plain-English guide. Two paths: a **2-minute offline path** (no SigNoz needed, watch the
telemetry in your browser console) and the **full live path** (everything lands in SigNoz:
the stitched trace, symbolicated errors, dashboards, funnel, timeline viewer).

## What you're looking at, in one paragraph

A frontend error used to be a dead end. One script tag later, the same bug reads like
English and the whole session is yours to replay.

One `<script>` tag in a webshop turns real user activity into OpenTelemetry: page loads,
clicks, fetches and JS errors become spans/logs, Web Vitals become metrics — and because
the SDK injects a W3C `traceparent` on every fetch, **a user's click becomes the ROOT of
the same trace your backend continues** (finger → fetch → API → work, one trace id). A
small Go service turns minified stack garbage back into readable source lines *as
queryable telemetry* (SigNoz issue #5494). Dashboards, alerts, a checkout funnel and a
session-timeline viewer sit on top.

---

## Path 1 — 2 minutes, zero infra

```bash
cd glasspane
npm install && npm run build        # SDK + CLI (first time only)
npm run demo                        # Meridian webshop → http://localhost:3333
```

Open http://localhost:3333, open devtools console. Click around:
- **Add to cart** → watch OTLP span batches pretty-print in the console (console exporter).
- **Checkout** → a 2.5 s fetch span; the button even tells you if the traceparent reached
  the backend ("trace stitched: true").
- **Break the cart** → a minified `TypeError` becomes an OTel ERROR log with a full stack.
- **Track my order** (does nothing on purpose) → click it 4× fast → a rage-click span.

Everything you see printed is exactly what would hit SigNoz — same wire format. Every span
carries `session.id` + `user.pseudo_id`, and every fetch span injected a W3C `traceparent`.

Offline checks: `npm test` (83 SDK + 9 CLI tests) · `npm run size` (9.89 KB gz vs 15 KB
gate) · `(cd services/symbolicator && go test ./...)` (golden symbolication tests) ·
`bash scripts/verify.sh` (all of it).

## Path 2 — the full live loop (~15 minutes)

**Step 0 — prerequisites.** SigNoz running and `SIGNOZ_API_KEY` set (Settings → API
Keys; this repo keeps it in the root `.env`). One-time collector config: browsers
preflight OTLP posts, so **your collector's OTLP HTTP receiver needs CORS** for the
page origin. In *your* collector config (stock `docker compose` SigNoz:
`otel-collector-config.yaml`), under `receivers.otlp.protocols.http` add:
```yaml
cors:
  allowed_origins: ["http://localhost:3333", "http://localhost:3399"]
  allowed_headers: ["*"]
```
then restart the collector container. In this repo's dev deployment the file is
`signoz/pours/deployment/ingester/ingester.yaml` and the restart is
`docker compose restart ingester` (already done on this machine; revert = delete the
cors block). **If you skip this, the SDK now warns once in the page console when its
batches are dropped** — that warning is your thread to pull:

```
[glasspane] dropped 1 event after retries — http://localhost:4318/v1/traces is unreachable…
```

The same warning is what you see if you run the offline tour with nothing listening on
`:4318`: the traces simply have nowhere to land, and the SDK says so once, plainly.

One more environment note: if the Web Vitals p75 panels return 500s on a "pours"-style
deployment, the ClickHouse `histogramQuantile` UDF may not be loaded — apply + revert
steps are in `assets/live-e2e-m2-stitched-trace.md` (§histogramQuantile UDF), a
pre-existing platform bug this project found and fixed.

**Step 1 — start the three services** (three terminals, from `glasspane/`):
```bash
npm run demo                                                  # webshop :3333
GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 go run ./services/symbolicator   # :4319
set -a; source .env; set +a                                   # SIGNOZ_API_KEY
node apps/session-timeline/server.js                          # timeline viewer :3399
```

**Step 2 — upload the shop's sourcemap** (what your CI would do):
```bash
node packages/cli/bin/glasspane.js sourcemap upload \
  --service meridian-web --release 1.4.2 apps/demo-webshop/public/dist/shop.min.js.map
```

**Step 3 — be the user.** Open **http://localhost:3333/?otlp=1&sym=1**
(`otlp=1` → telemetry to SigNoz, `sym=1` → error logs via the symbolicator).
Browse, add to cart, click **Checkout**, click **Break the cart**, rage-click
**Track my order**.

**Step 4 — see it in SigNoz** (http://localhost:8080):
1. **Services** → `meridian-web` (the browser!) and `meridian-api` are both there.
2. **Traces explorer** → filter `name = 'user.click'` → open the ~2.5 s one → the
   waterfall reads `user.click → HTTP POST → POST /api/checkout → checkout.process`,
   two services, one trace. That's the category proof.
3. **Logs explorer** → severity ERROR → the TypeError carries BOTH
   `exception.stacktrace` (minified) and `exception.stacktrace.symbolicated`
   (`renderItems (src/cartlist.js:7:22)`), `stack.symbolicated=true`, `error.group_id`.
4. **Dashboards** → import once: `SIGNOZ_URL=http://localhost:8080 bash dashboards/import.sh`
   → GLASSPANE / Web Vitals · Errors · Sessions & Interactions (all populated by your
   clicks; includes the rage-click hotspots table, the broken-stitch detector, errors by
   feature-flag combo and symbolication-gaps panels). Alerts land at /api/v2/rules.
5. **Funnels** (Traces → Funnels) → "Meridian checkout — click to backend" shows real
   drop-off percentages from your session.

**Step 5 — the Session Timeline.** Open **http://localhost:3399**, paste your
`session.id` (console printed it at init, or click a recent-session link in the empty
state) → the whole journey on one screen; the error card shows the symbolicated stack in
green; every fetch deep-links into the SigNoz trace view.

**Party tricks:**
- `?release=1.4.3` → break the cart → the Errors dashboard's release panel shows the
  error arriving with 1.4.3 (Sentry-style release correlation).
- `?flags=new-checkout,express-pay` → Checkout throws ONLY with both flags on —
  find it with `feature_flags CONTAINS 'new-checkout' AND feature_flags CONTAINS 'express-pay'`.
- Privacy: type anything into the newsletter email/promo inputs — then search all of
  ClickHouse for it. Zero hits. Input values are never captured.
- Cross-project: with ARGUS serving on :7331, break the cart 15+ times — the GLASSPANE
  error-spike alert fires and ARGUS autonomously investigates your frontend incident
  (see assets/e6-argus-rca-of-glasspane-incident-inv-0d3daf4f0f.md for a real one).

## Reproducible deployment

`deploy/casting.yaml` + `deploy/casting.yaml.lock` rebuild the exact SigNoz backend
every live claim in `assets/` was verified against — stock self-hosted SigNoz
v0.132.2 (docker compose) plus four config deltas: the collector CORS allow-list
above, the two ClickHouse fixes that make `histogramQuantile` load and accept a
scalar quantile (without them every percentile panel 500s), and `metric_log`
disabled for instance stability. Run `cd deploy && foundryctl cast` (or
`foundryctl forge` to regenerate `pours/` without deploying). It deploys **SigNoz
only** — GLASSPANE is a browser bundle, so you still serve the demo shop (`:3333`)
and, for readable stacks, run the symbolicator (`:4319`). Validation receipt:
`assets/foundry-casting-validation.txt`.

## Instrumenting YOUR app

The SDK is **not published to npm yet** — build it from source
(`npm install && npm run build` in `glasspane/`), then serve
`packages/browser/dist/glasspane.iife.js` from your app and add:

```html
<script src="/glasspane.iife.js"
        data-endpoint="https://your-collector:4318" data-app="my-web" data-release="1.0.0"
        data-logs-endpoint="https://your-symbolicator:4319"></script>
```
`node packages/cli/bin/glasspane.js init` prints that snippet for you (it becomes
`npx glasspane init` once the CLI is published),
or bundle `packages/browser/dist/index.js` + `Glasspane.init({...})`
(`npm i @glasspane/browser` arrives once the packages are published).
Options: packages/browser/README.md.
Defaults you don't have to think about: PII scrubbing ON (no input values, ever), DNT
honored, 1000 events/min cap, sendBeacon on unload, session ids never on histograms.

## Browser support matrix

Verified live on **Chromium, Firefox, and WebKit** (the Safari engine) with a real
Playwright session grid — `scripts/crossbrowser/smoke.py` drives page load → browse →
add-to-cart → search → checkout → break-the-cart → rage burst per engine, first in
console-exporter mode, then in OTLP mode with per-engine query-back into SigNoz. Run it
yourself: `bash scripts/crossbrowser/run.sh` (console, self-contained, no SigNoz) or
`python3 scripts/crossbrowser/smoke.py --otlp` (full live). Evidence + exact queries:
`assets/live-crossbrowser-verification.md`.

**Every core RUM feature works identically on all three engines** and lands in SigNoz:
sessions, `page.load`/`user.click`/fetch spans, interaction-rooted **traceparent
stitching**, custom `track()` spans, rage/dead clicks, JS-error logs, **symbolication**,
`sendBeacon` unload flush, and the **privacy scrub** (a fake email typed into a form → 0
leaks on the wire, all three engines). No SDK change was needed — the standards-clean
design already handled every engine (bundle unchanged, 9.89 KB gz; 83 tests green).

The only genuine differences are two Web-Vitals signals, and they trace to platform
reality, not to GLASSPANE:

| Signal / feature | Chromium | Firefox | WebKit | Why |
|---|---|---|---|---|
| Sessions, spans, errors, stitching, symbolication, beacon, privacy | works | works | works | standards-clean, engine-agnostic |
| Web Vital **LCP / FCP / TTFB / FID** | works | works | works | `paint`/`navigation`/`largest-contentful-paint`/`first-input` present on all three (WebKit added LCP in Safari 16.4+) |
| Web Vital **INP** | works\* | works\* | works\* | `event` entry-type present on all three; value only finalizes under real interaction latency (headless demo traffic populates none — including Chrome) |
| Web Vital **CLS** | works | **not supported** (degrades gracefully) | **not supported** (degrades gracefully) | `layout-shift` entry-type is Chromium-only; web-vitals' `onCLS` never fires elsewhere, SDK emits no error |
| **Long-task / LoAF** attribution | works | **not supported** (degrades gracefully) | **not supported** (degrades gracefully) | `longtask`/`long-animation-frame` entry-types are Chromium-only |

`*` INP and CLS also read "No Data" under the canned **headless** demo traffic on *every*
engine (no layout shifts, no measurable interaction latency) — real browsers populate INP
everywhere and CLS on Chromium. "Degrades gracefully" = the SDK feature-detects, throws
nothing, and simply omits the unsupported metric.

Ground truth (`PerformanceObserver.supportedEntryTypes`, read live): Firefox and WebKit
both expose `event, first-input, largest-contentful-paint, mark, measure, navigation,
paint, resource`; Chromium adds `element, layout-shift, longtask, long-animation-frame,
visibility-state`. That single delta explains the whole CLS / long-task column.

## Live demo symbolication

Pressing **Break the cart** on the public demo throws a real `TypeError` inside minified
code. The Live Telemetry drawer sends that raw stack to `/api/symbolicate` — a small Go
function deployed alongside the page — and replaces the minified frame with the resolved
one, `renderItems (src/cartlist.js:7:22)`.

It is the same resolution code the service runs: `apps/demo-webshop/build.js` copies
`stackparse.go` and `symbolicate.go` out of `services/symbolicator` at build time, so the
two cannot drift. Only storage differs. The function carries **one** sourcemap — the demo
shop's own, embedded at build time from the same build that produced the `shop.min.js` the
page serves — and has **no upload path at all**: not a disabled endpoint, an absent one. A
stack for any other service or release comes back unchanged with `"resolved": false`.

Being same-origin, there is no CORS involved, and nothing to keep awake.

The page never invents a frame. If the function does not answer, returns `resolved:false`,
or is rate limited, the drawer says the frame stayed minified — which is the truth. The
only frame it will ever display is one the symbolicator returned.

Rate limiting is a per-instance token bucket (10/min, burst 20). Serverless instances are
ephemeral and parallel, so a client spread across them gets a multiple of that budget and a
cold start resets it: it blunts a runaway page, and is not a defence against a determined
caller. The platform's own limits are what actually stand in front of it.

## The honest asterisks

- CLS panels show No Data under headless demo traffic (no layout shifts happen) — real
  browsers populate them.
- The funnel correlates steps within one (stitched) trace; cross-page funnels are roadmap.
- Cross-browser verified on Chromium, Firefox, and WebKit (Safari engine) — see the
  Browser support matrix below. The only real gaps are CLS + long-task attribution
  (Chromium-only PerformanceObserver entry types; the SDK degrades gracefully).
- Sourcemap matching is by (service, release); debug-ID injection is designed, not built.
- Two deployment fixes were needed on this SigNoz pour (documented in
  assets/live-e2e-m2-stitched-trace.md): OTLP CORS (expected) and a pre-existing broken
  histogramQuantile UDF config (glob + arg-type) that GLASSPANE's live verification caught.

## Edge-case inventory (what's tested, handled, or honestly not)

An adversarial product audit produced this inventory; every "handled-but-untested" row was
then closed with unit tests and the cheap high-impact handlers implemented. Legend: **T** = tested · **H** = handled in code, untested · **U** = unhandled.

| Scenario | Status | Notes / where |
|---|---|---|
| OTLP endpoint down / adblocker blocks collector | **T** | retry ×3 + capped backoff + drop tested; **one console.warn fires even without debug** on the first dropped batch (transport.test.ts) |
| Flaky network (intermittent failures) | **T** | backoff gate pauses flush; bounded drop-oldest queue tested |
| CSP `connect-src` blocks fetch/beacon | **T** | fetch rejection → retry path; sendBeacon throw → keepalive-fetch fallback (both in transport.test.ts) |
| sendBeacon / keepalive-fetch 64 KB payload cap | **T** | beacon payloads now chunked ≤60 KB (`chunkBySize`), every event delivered — tested |
| HTTP 400 from collector (malformed payload) | **T** | counted `dropped` (never `sent`), no futile retries — tested |
| Event-rate flood / huge sessions | **T** | 1000/min limiter + 5000/session ceiling unit-tested |
| storage unavailable (private mode/quota) | **T/H** | `safeStorage` in-memory fallback; covered by storage tests |
| Multi-tab user | **U** (documented) | sessionStorage ⇒ one session per tab — deliberate privacy-lean default, documented in packages/browser/README.md; cross-tab continuity is roadmap |
| SPA frameworks beyond History API | **T/U** | pushState/replaceState/popstate/hashchange tested (spa.test.ts); Navigation API not hooked (roadmap) |
| Rage/dead click heuristics | **T** | rage burst, dead click, DOM-mutation suppression, and SDK-flush-masking all unit-tested (rage.test.ts) |
| Web Vitals emission | **T** | no-PerformanceObserver environment pinned: never throws, never fabricates (vitals.test.ts) |
| Script-tag auto-init branch | **H** | configFromScript tested; the currentScript auto-init side effect itself is exercised by the demo shop, not unit-tested (needs a non-`__GLASSPANE_TEST__` bundle load) |
| Sourcemap missing for (service,release) | **T** | golden tests + live: passthrough with `stack.symbolicated=false` |
| Sourcemap version mismatch (wrong release) | **T** | `TestPassthroughUnknownRelease` (uploads 1.4.2, errors from 9.9.9 → flagged passthrough) |
| Symbolicator down while `logsEndpoint` set | **T** | logs now **fall back to the direct OTLP endpoint** after retries — unsymbolicated beats lost (transport.test.ts) |
| Symbolicator up, upstream SigNoz down | **T/H** | payload logged, never 5xx'd to the SDK; tested for `-` mode |
| Corrupt / oversized sourcemap upload | **T** | parse-reject tested; 64 MB cap; upload auth now opt-in via `GLASSPANE_UPLOAD_TOKEN` (tested) |
| Path traversal via service/release names | **T** | `validPathComponent` + `filepath.Base` — tested |
| Viewer: query failure / >24 h session / malicious error strings | **T** | XSS-inertness + HTTP-500 surfacing tested (apps/session-timeline/test/); lookback message for old sessions |

Remaining honest gaps: Navigation-API routers, cross-tab sessions, a circuit breaker
for a permanently-down collector (every batch still retries 3×), and unit coverage for
the script-tag auto-init side effect.
