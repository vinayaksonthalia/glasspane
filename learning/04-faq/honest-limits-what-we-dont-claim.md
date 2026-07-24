# Honest Limits — what we do NOT claim

**In one line:** The boundaries of GLASSPANE, stated plainly — because for a project whose headline is *privacy and discipline*, knowing your own edges is the whole credibility.

## ELI10

A good camera-installer tells you where the blind spots are *before* they leave — "this one covers the door, but not the alley, and here's why." That honesty is what makes you trust the cameras that *do* work. This is our list of "here's what GLASSPANE can't do (yet)," said out loud on purpose.

---

## Limit 1 — CLS + long-task attribution are Chromium-only (everything else is cross-browser)

**We DO now claim** cross-browser support — verified, not assumed — with two precisely-scoped Web-Vitals exceptions.

This used to read "Chrome is the only verified path." It isn't anymore. We built a real Playwright grid (`scripts/crossbrowser/smoke.py`) and drove a full session — page load, browse, add-to-cart, search, checkout, break-the-cart, rage burst, plus a privacy probe — in **Chromium, Firefox, and WebKit (the Safari engine)**, first in console-exporter mode, then in OTLP mode with per-engine query-back into SigNoz. Result: **every core feature works identically on all three** — sessions, spans, interaction-rooted traceparent stitching, custom events, rage/dead clicks, JS-error logs, symbolication, `sendBeacon` unload flush, and the privacy scrub (fake email → 0 leaks on the wire, every engine). It all lands in SigNoz per engine. **No SDK change was required**; the bundle is still 9.87 KB gz and 83 tests are green.

The honest exceptions, and *only* these: **CLS and long-task/LoAF attribution are Chromium-only**, because the `layout-shift` and `longtask` `PerformanceObserver` entry types don't exist in Firefox or WebKit (read live from `PerformanceObserver.supportedEntryTypes`). The SDK feature-detects and **degrades gracefully** — no thrown error, the metric is simply absent. LCP/FCP/TTFB/FID/INP entry-types are present on all three (WebKit even added LCP in Safari 16.4+, so the old "Safari lacks LCP" assumption was wrong). A pleasant surprise from the grid: the symbolicator resolves V8, SpiderMonkey, **and** JSC stack formats — three different raw stack shapes, one identical symbolicated source frame. Full evidence + exact queries: `assets/live-crossbrowser-verification.md`.

---

## Limit 2 — no session replay (a deliberate choice)

**We do NOT claim** to record the DOM / replay sessions.

Rage clicks, dead clicks, and the session timeline give ~80% of session-replay's value at ~0% of the DOM-recording privacy risk. Faro made the same call. This is a *design decision*, not a gap — recording every pixel of a user's screen is exactly the kind of privacy liability a project headlined on privacy should refuse.

---

## Limit 3 — sourcemap matching is by (service, release); debug-IDs are designed, not built

**We do NOT claim** debug-ID sourcemap injection.

Symbolication matches on `(service.name, service.version)` release pairs. The more robust debug-ID approach (a build-plugin that stamps a unique ID into both bundle and map) is *designed but the build-plugin half is roadmap.* If you upload the wrong release's map, the frame passes through flagged `stack.symbolicated=false` rather than mis-resolving — an honest miss, tested (`TestPassthroughUnknownRelease`).

---

## Limit 4 — the funnel is within one stitched trace; cross-page funnels are roadmap

**We do NOT claim** multi-page funnel analysis.

The checkout funnel correlates steps *within one stitched trace* and shows real drop-off. Correlating a user's journey *across separate page loads* into one funnel is roadmap. What we show is real; the boundary is one trace.

---

## Limit 5 — multi-tab users get one session per tab

**We do NOT claim** cross-tab session continuity.

`session.id` lives in `sessionStorage`, which is per-tab — so a user with three tabs open is three sessions. This is a **deliberate privacy-lean default** (documented in the SDK README); cross-tab continuity is roadmap. We'd rather under-link sessions than over-track a person across tabs.

---

## Limit 6 — CLS panels show No Data under headless traffic

**We do NOT claim** every panel populates in the demo.

CLS (Cumulative Layout Shift) needs *real layout shifts*, which headless demo traffic doesn't produce — so those panels read "No Data" in the canned demo. Real browsers populate them. We say this in the honest-asterisks list rather than letting a reader wonder why a panel is empty.

---

## Limit 7 — sampling defaults to 100%; production tuning is guidance, not automatic

**We do NOT claim** auto-tuned sampling.

`sampleRate` defaults to 1.0 (100%) for the demo so nothing is missed. Production guidance (turn it down) is documented, not auto-applied. A real high-traffic deployment must set it; we don't pretend the default is production-ready.

---

## Limit 8 — CORS on the collector is a required prerequisite

**We do NOT claim** zero-config ingestion into a live SigNoz.

Browsers preflight OTLP posts, so the collector's OTLP HTTP receiver **must** allow the page origin (`cors.allowed_origins`). It's a one-line config, documented — but it *is* a prerequisite, and skipping it silently drops every batch (now with a one-time console warning). We name it up front instead of letting it be the first-run mystery.

---

## Limit 9 — the packaging surface was honest-but-incomplete (and we said so)

**We do NOT claim** a published npm package or hosted CI (yet).

Our own audit caught the docs promising `npm i @glasspane/browser` (unpublished) and "CI-gated" (the gate was real but *local*). We fixed the words to match the receipt: install docs now say "build from source until the packages are published," the size gate is described as `verify.sh`-run with a CI workflow shipped-and-ready, and an MIT LICENSE was added. The machinery was always honest; a few doc lines had reached past it, and we corrected them rather than defend them.

---

## The one-paragraph version (in a hurry)

**Cross-browser verified on Chromium, Firefox, and WebKit** — every core feature works on all three and lands in SigNoz; the only real gap is **CLS + long-task attribution, which are Chromium-only** (Firefox/WebKit lack the `layout-shift`/`longtask` entry types; the SDK degrades gracefully). There's **no session replay** (deliberate — rage/dead clicks + timeline at a fraction of the privacy risk). Sourcemaps match by **(service, release)**; debug-IDs are designed, not built. The funnel lives **within one stitched trace**; multi-tab users are **one session per tab** (privacy-lean). **CLS** needs real browsers; **sampling** defaults to 100% with production tuning as guidance; **collector CORS** is a required one-line prerequisite. And the *packaging* surface (npm publish, hosted CI) was still in progress — which our own audit flagged, and we fixed the words to match the receipt. Everything on the hero path — the stitched trace, symbolication, privacy, the dashboards — is live-verified with evidence in `assets/`.

---

## Related

- [hard-questions-answered.md](hard-questions-answered.md) — the full FAQ.
- [newbie-glossary.md](newbie-glossary.md) — definitions for CORS, sampling, CLS, cardinality, and more.
- [../06-bug-hunt.md](../06-bug-hunt.md) — how we found these limits (including the ones we caught in ourselves).
- [../../DOCS.md](../../DOCS.md) — the canonical "honest asterisks" and edge-case inventory.
