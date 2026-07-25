# Hard Questions, Answered

**In one line:** Every sharp question a skeptical engineer (or a curious beginner) would fire at GLASSPANE, answered honestly, with a pointer to the evidence.

## ELI10

We built a camera for the front door of SigNoz's shop. A skeptic walks up and starts poking it: "Isn't this just Sentry? What about my privacy? What if an ad-blocker eats it? What breaks on Firefox?" This page is our honest answers — no bluffing, every answer pointing at a real file or a live-verified fact.

---

## Isn't this just Sentry / Datadog RUM / Grafana Faro?

No, and the difference is specific. Those are all real RUM products — but: **Faro doesn't stitch browser sessions into OTel *backend* traces**, **Sentry isn't OTel-native**, and Datadog RUM is a separate paid product bolted alongside your (free) SigNoz. GLASSPANE is **standards-pure OpenTelemetry** *and* goes deeper into SigNoz's own query surface than any of them — trace funnels on frontend spans, NOT-EXISTS broken-stitch detection, `hasAll` feature-flag debugging, release correlation. The category exists elsewhere; making the frontend a *first-class citizen of SigNoz's existing surfaces* — one `trace_id` from click to SQL — is what's novel here.

---

## Prove the stitch is real and not two separate traces.

An independent auditor reproduced it without trusting our screenshots: their own checkout click produced ONE trace (`12a0b1b9b356c9cb913edb3de9e1cd4f`) — `user.click` (root, meridian-web) → `HTTP POST` → `POST /api/checkout` (meridian-api) → `checkout.process` 2.5 s. Two services, four spans, one trace ID. The demo shop even reads back "trace stitched: true" on every checkout, so it proves its own claim on each click. Getting the browser span to *root* the backend trace requires correct W3C `traceparent` propagation + an instrumented backend + collector CORS — a team that tries it Saturday night demos two disconnected traces. (Evidence: `assets/live-e2e-m2-stitched-trace.md` + the waterfall screenshot.)

---

## What about privacy? RUM SDKs are a privacy nightmare.

We prove it instead of claiming it. A traffic-bot persona typed `vinayak.secret@example.com` and a `SECRETCODE` string into the shop's forms; then we searched **all of ClickHouse** — log bodies, span attributes, metric labels — for them. **Zero occurrences.** The SDK simply never captures input values at all, and a default-on scrubber redacts emails, tokens, and 7+-digit runs from URLs/messages/stacks. DNT is honored, `setConsent(false)` halts emission, and `?glasspane=off` is a kill switch. Every event passes through *one* gate so nothing can bypass policy. (This discipline even caused a *real* bug — the scrubber briefly redacted our own session IDs; see [../06-bug-hunt.md](../06-bug-hunt.md).)

---

## What happens when an ad-blocker or CSP blocks the collector?

Tested. If the OTLP endpoint is down or an ad-blocker blocks it: retry ×3 with capped backoff, then a bounded drop-oldest queue — *and one `console.warn` fires even without debug mode on the first dropped batch*, so a developer isn't left staring at silence. If CSP `connect-src` blocks fetch, the sendBeacon path has a keepalive-fetch fallback. If beacon payloads exceed the 64 KB browser cap, they're chunked. The failure philosophy is "never lose the record where we can, and never fail silently." (See the edge-case inventory in [../../DOCS.md](../../DOCS.md).)

---

## What breaks on Firefox / WebKit?

Nothing on the core path — and that is measured, not assumed. This answer used to say "Chrome is the only verified path"; we then built the Playwright grid (`scripts/crossbrowser/smoke.py`) and ran a full session in **Chromium, Firefox, and WebKit (the Safari engine)**, in console-exporter mode and then in OTLP mode with per-engine query-back into SigNoz. Sessions, spans, interaction-rooted traceparent stitching, custom events, rage/dead clicks, JS-error logs, symbolication, `sendBeacon` unload flush and the privacy scrub all behave identically on all three and land in SigNoz per engine — **with no SDK change required** (`assets/live-crossbrowser-verification.md`).

The one real gap: **CLS and long-task attribution are Chromium-only**, because Firefox and WebKit expose no `layout-shift` / `longtask` entry types. The SDK degrades gracefully — those signals are simply absent, never faked. Long-task perf attribution and load suites remain documented-but-not-run.

---

## Is "9.89 KB" and "CI-gated" real?

The 9.89 KB is real and re-runnable — `npm run size` against a 15 KB `size-limit` gate on the built IIFE bundle (an auditor independently measured 9.24 KB on their build). The word "CI-gated" we walked back: for most of the build the gate ran *locally* in `verify.sh` (there wasn't even a git repo yet), so we now say "size-gated in `verify.sh`, CI workflow included and live once the repo is public." The gate is real; where it runs is stated plainly. That correction came out of our own audit — the honesty is part of the point.

---

## Does the symbolication actually answer issue #5494, or is it a demo trick?

It's the real thing, because it's **re-emitted telemetry, not a UI overlay.** After a real browser hit "Break the cart," the log in SigNoz carried both stacks side by side: the minified original *and* `exception.stacktrace.symbolicated` reading `renderItems (src/cartlist.js:7:22)`, with `stack.symbolicated=true` and an `error.group_id`. Because those are ClickHouse *attributes*, you can group errors, alert on them, and build a "symbolication gaps" panel on `stack.symbolicated = false` — in the stock SigNoz UI. Anyone can run `source-map` in a script; making the readable stack queryable/alertable/groupable in ClickHouse is the product answer #5494 actually asked for. (Before/after screenshots in `assets/`.)

---

## Did you really find a bug in SigNoz itself?

Yes — and fixed it, with revert steps, headed upstream. Every p75 Web Vitals panel 500'd. The cause wasn't our query: SigNoz's `histogramQuantile` UDF loader globbed `'*function.yaml'` while the mounted file is `functions.yaml`, so the UDF had **never loaded**, and every histogram-percentile query on that instance had 500'd since day zero — nobody noticed because nothing before GLASSPANE queried percentiles from custom histograms. A second layer (an `Array(Float64)` vs `Float64` arg type) surfaced after the glob fix. Both edits carry apply/revert steps in `assets/live-e2e-m2-stitched-trace.md`. Live verification of your feature is also an integration test of the platform.

---

## A sibling project found a bug in *yours*? Isn't that embarrassing?

It's the opposite — it's the ecosystem story. TELELENS (the cost-profiler track) scanned the same live SigNoz and flagged our metrics as a label bomb (its finding F-024): our spec allowed `session.id` on *counters*, so `browser.sessions.count` minted one new time series per visitor — 37 and climbing. Our cardinality guard was tested, documented, and *wrong by specification* (a carve-out we'd left in the principle). We deleted the carve-out; uniqueness now comes from `count_distinct(session.id)` over spans, with a regression test. Two lessons: a carve-out in a principle is a bug waiting for scale, and **cross-project telemetry review works** — a tool built to find *other people's* waste found ours, reproducibly.

---

## How is this "Best Use of SigNoz" if the category exists elsewhere?

Because we didn't just *read* one API — we fed a brand-new signal category into *every* SigNoz surface (ingestion, traces, logs, metrics, dashboards, alerts, query_range) *and* into its most advanced ones (funnels, NOT EXISTS, `hasAll`, release group-by) that even the showcase rubric cards say almost no tool can do. And the cross-project moment — GLASSPANE's alert firing a webhook that a sibling agent, ARGUS, autonomously investigates — is a use of the whole SigNoz ecosystem a single tool can't tell alone.

---

## Related

- [honest-limits-what-we-dont-claim.md](honest-limits-what-we-dont-claim.md) — the boundaries we deliberately don't cross.
- [newbie-glossary.md](newbie-glossary.md) — every term above, in plain English.
- [../06-bug-hunt.md](../06-bug-hunt.md) — the UDF bug, the flaky-test privacy bug, and F-024 in full.
- [../../assets/](../../assets/) — the live-verification evidence behind every claim above.
