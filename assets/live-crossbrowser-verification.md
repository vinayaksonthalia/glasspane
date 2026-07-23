# Live cross-browser verification — Chromium · Firefox · WebKit

_Closing GLASSPANE's biggest known limitation. Dated Jul 24, 2026. This converts the
old "Chrome is the only verified path" honest-limit into a real three-engine proof plus a
precise, evidence-backed compatibility matrix for the few things that genuinely differ._

**One line:** every core RUM feature works identically on Chromium, Firefox, and WebKit
(the Safari engine) and lands in SigNoz per engine; the only real differences are two
Web-Vitals signals — **CLS and long-task/LoAF attribution are Chromium-only**, because the
underlying `PerformanceObserver` entry types don't exist in Firefox/WebKit. The SDK
feature-detects and degrades gracefully (no errors, the vital is simply absent). **No SDK
change was required** — the standards-clean design already handled all three engines.
Bundle unchanged at **9.87 KB gz**; **83 SDK tests** still green.

## How this was verified (reproducible)

- Harness: `scripts/crossbrowser/smoke.py` (Playwright, python3, bundled engines
  chromium/firefox/webkit). Self-contained console-mode runner:
  `bash scripts/crossbrowser/run.sh` (also wired opt-in into `verify.sh` via
  `GLASSPANE_CROSSBROWSER=1`). Full live proof:
  `python3 scripts/crossbrowser/smoke.py --engines chromium,firefox,webkit --otlp`.
- Engines installed with `python3 -m playwright install firefox webkit`
  (firefox-1522, webkit-2287 / WebKit 26.4 ≈ Safari 26).
- For EACH engine, a real session drives: page load → product browse → add-to-cart →
  search → checkout (slow 2.5 s endpoint) → break-the-cart (minified `TypeError`) →
  rage-click burst, plus typing a fake email into the newsletter form (privacy probe).
- **Phase A (console exporter):** assert the SDK pretty-prints span/vital/error batches
  to each engine's console.
- **Phase B (OTLP, `?otlp=1&sym=1`):** intercept the exact OTLP payloads on the wire per
  engine (authoritative), fire `pagehide` to exercise the `sendBeacon` unload flush, then
  query SigNoz back (v5 `/api/v5/query_range`). Each engine's session is tagged with a
  unique feature flag `xbrowser-<runid>-<engine>` so per-engine data is distinguishable in
  SigNoz. Run captured here: `run_id=6a628237`; raw results in
  `assets/live-crossbrowser-run.json`.
- Live stack: Meridian `:3333`, symbolicator `:4319` (release `meridian-web@1.4.2`
  sourcemap uploaded), SigNoz `:8081`, OTLP `:4318`.

## Result matrix (feature × browser — all live-verified)

| Feature | Chromium | Firefox | WebKit (Safari) |
|---|---|---|---|
| `page.load` span | ✅ | ✅ | ✅ |
| `user.click` interaction span (roots the trace) | ✅ | ✅ | ✅ |
| fetch/XHR spans (`HTTP GET`/`HTTP POST`) | ✅ | ✅ | ✅ |
| **traceparent stitching** (browser span roots backend trace) | ✅ | ✅ | ✅ |
| custom `Glasspane.track()` spans | ✅ | ✅ | ✅ |
| rage/dead click (`user.interaction`) | ✅ | ✅ | ✅ |
| JS error → `ERROR` log (`exception.*` semconv) | ✅ | ✅ | ✅ |
| **Symbolication** (source frames, `stack.symbolicated=true`) | ✅ | ✅ | ✅ |
| `sendBeacon` flush on page close/`pagehide` | ✅ | ✅ | ✅ |
| **Privacy scrub** (fake email → 0 leaks on the wire) | ✅ 0 | ✅ 0 | ✅ 0 |
| Data lands in SigNoz (per-engine tagged) | ✅ 14 spans / 1 err | ✅ 14 / 1 | ✅ 14 / 1 |
| Web Vital **LCP** | ✅ | ✅ | ✅ |
| Web Vital **FCP** | ✅ | ✅ | ✅ |
| Web Vital **TTFB** | ✅ | ✅ | ✅ |
| Web Vital **FID** (`first-input`) | ✅ supported | ✅ supported | ✅ supported |
| Web Vital **INP** (`event` entry-type) | ✅ supported* | ✅ supported* | ✅ supported* |
| Web Vital **CLS** (`layout-shift`) | ✅ | ❌ not supported | ❌ not supported |
| **Long-task / LoAF** attribution | ✅ | ❌ not supported | ❌ not supported |

`*` INP's `event` entry-type is present on all three engines, but web-vitals only finalizes
an INP/CLS value when there is real layout shift / measurable interaction latency —
**headless synthetic traffic populated neither on ANY engine, including Chrome.** So the
empty CLS/INP under demo traffic is a *traffic-condition* caveat (already documented for
CLS), distinct from the *architectural* CLS gap on Firefox/WebKit below.

### The one genuine cross-browser difference, with evidence

`PerformanceObserver.supportedEntryTypes`, read live per engine (this is the ground truth
the matrix is built from):

- **chromium:** `element, event, first-input, largest-contentful-paint, layout-shift,
  long-animation-frame, longtask, mark, measure, navigation, paint, resource,
  visibility-state`
- **firefox:** `event, first-input, largest-contentful-paint, mark, measure, navigation,
  paint, resource`
- **webkit:** `event, first-input, largest-contentful-paint, mark, measure, navigation,
  paint, resource`

`layout-shift` (→ CLS) and `longtask`/`long-animation-frame` (→ long-task attribution)
exist **only in Chromium**. web-vitals' `onCLS` internally guards on
`supportedEntryTypes.includes('layout-shift')` and simply never fires on Firefox/WebKit;
the SDK's `initVitals` also wraps registration in try/catch. Net effect: **graceful
degradation — no thrown error on any engine, the CLS metric is just absent.** Verified: all
three engines completed every phase with zero SDK errors.

Notable positive surprise: **WebKit now supports `largest-contentful-paint`** — modern
Safari (16.4+) added LCP, so the old assumption that "Safari lacks LCP" is out of date.
LCP emitted live on all three engines.

## Symbolication across three different stack-trace formats (the strong finding)

The same minified `TypeError` was thrown in each engine; each engine serialized the stack
in its **own format**, and the Go symbolicator resolved all three to the identical source
frame — proof the frame parser is format-agnostic (V8 *and* SpiderMonkey/JSC):

**Chromium (V8 — `at func (url:line:col)`):**
```
raw:  at b (http://localhost:3333/dist/shop.min.js:1:29)
sym:  at renderItems (src/cartlist.js:7:22)  → breakCart (src/cartlist.js:15:10)  → HTMLButtonElement.<anonymous> (src/shop.js:232:68)
```
**Firefox (SpiderMonkey — `func@url:line:col`):**
```
raw:  b@http://localhost:3333/dist/shop.min.js:1:29
sym:  at renderItems (src/cartlist.js:7:22)  → breakCart (src/cartlist.js:15:10)  → G/< (src/shop.js:232:68)
```
**WebKit (JSC — `func@url:line:col`, different column offsets):**
```
raw:  b@http://localhost:3333/dist/shop.min.js:1:32
sym:  at renderItems (src/cartlist.js:7:22)  → breakCart (src/cartlist.js:15:10)  → src/shop.js:232:68
```
All three carried `stack.symbolicated=true` in SigNoz. Note the raw column numbers differ
per engine (V8 `1:29`, WebKit `1:32`) yet resolve to the same source line — the sourcemap
plus a tolerant frame parser absorb the engine differences.

## Exact SigNoz query-back (per engine)

v5 `/api/v5/query_range` (scalar `count()`), tag `xbrowser-6a628237-<engine>`:

- spans: `service.name = 'meridian-web' AND feature_flags CONTAINS 'xbrowser-6a628237-<engine>'`
  → **14** each (chromium / firefox / webkit).
- error logs: `feature_flags CONTAINS 'xbrowser-6a628237-<engine>' AND severity_text = 'ERROR'`
  → **1** each.
- interaction roots: `... AND name = 'user.click'` → **1** each (only the checkout click
  causes a fetch, so exactly one interaction-rooted trace per session — correct SDK
  behavior, not a miss).

Traceparent stitching confirmed per engine two ways: the checkout fetch carried a valid
`00-…` `traceparent` header (captured on the wire), and the demo's self-reporting Checkout
button read **"trace stitched: true"** in all three engines.

## What was fixed vs. documented

- **Fixed:** nothing in the SDK — it already worked on all three engines. (Bundle stays
  9.87 KB gz, 83 tests green.) The only repo additions are the verification harness
  (`scripts/crossbrowser/`), this evidence, and the docs/matrix updates.
- **Documented (real, cheap-to-fix-would-be-wrong-to-fake):** CLS and long-task/LoAF
  attribution are Chromium-only by platform reality; the SDK degrades gracefully. See the
  new **Browser support matrix** in DOCS.md.

## Environment note (for reproducers)

On this machine host `:8080` was occupied by an unrelated stray `python -m http.server`,
so the SigNoz UI/API container was republished on host `:8081` via a temporary, documented
compose override (`signoz/pours/deployment/compose.override.yaml`, `ports: !override`).
Revert = delete that file and `docker compose up -d signoz-signoz-0`. Query scripts read
`SIGNOZ_URL` (defaulted to `:8081` here). Nothing about the SDK or the browsers depends on
the port; only the query-back leg does.
