# The Tech Stack — every choice, and the honest trade-off

**In one line:** A hand-rolled OTLP layer instead of the OTel JS SDK (9.89 KB vs 40–60 KB), `web-vitals` as the only runtime dependency, a Go symbolicator, OTLP/HTTP JSON over protobuf, and a filesystem sourcemap store — each choice made to keep one script tag tiny, private, and standards-pure.

---

## ELI10

Building GLASSPANE is like designing the smallest possible backpack that still carries everything a hiker needs. Every gram counts, because it has to load on a stranger's web page without slowing it down. So each part is a decision: what do we *build ourselves* to stay light, what do we *borrow* because re-building it would be reckless, and what do we deliberately *leave out*? This page walks each one and says, honestly, why — and what we gave up.

---

## The choices, at a glance

| Decision | Choice | Why | The trade-off we accepted |
|---|---|---|---|
| Telemetry layer | **hand-rolled OTLP/HTTP JSON** (~200-line encoder) | the OTel JS SDK is 40–60 KB gz — busts the ≤15 KB budget on its own | we maintain our own encoder instead of importing one |
| Web Vitals | Google's `web-vitals` (only runtime dep, ~2 KB) | re-implementing PerformanceObserver heuristics is high-risk, zero-reward | one dependency, chosen deliberately |
| Wire format | OTLP/HTTP **JSON** (not protobuf) | no protobuf runtime in the bundle; works with `sendBeacon` blobs | slightly larger payloads than protobuf |
| Symbolicator | **Go** service, filesystem store | spec mandates Go; a static binary suits a "small service"; mature `go-sourcemap` resolver | filesystem+index instead of SQLite (trivially migratable) |
| Symbolication model | **re-emit as telemetry**, not a UI patch | readable frames become queryable/alertable/groupable in ClickHouse | a service to run, not just a script |
| Session storage | `sessionStorage` for `session.id`, `localStorage` for pseudo id | matches OTel session-spec draft; privacy-lean | one session per tab (documented) |
| Build | tsup → dual IIFE + ESM | IIFE for the zero-build script tag, ESM for bundlers | two build targets to maintain |
| Tests | vitest + happy-dom (offline) + Go golden tests | everything runs with no browser and no backend | cross-browser is a separate, deferred suite |

---

## The load-bearing decision: hand-rolled OTLP

The single most important choice was **not** using the official OpenTelemetry JavaScript SDK. `@opentelemetry/sdk-trace-web` plus exporters is roughly 40–60 KB gzipped — which blows the ≤15 KB budget before we've written a line of our own code. The whole pitch is "one tiny script tag"; a 60 KB RUM agent is a non-starter on a real page.

So we emit OTLP/HTTP **JSON** directly — spans, logs, and metrics — in about 200 lines. The insight that makes this safe: **the wire format is the stable contract; the SDK is not.** We keep the semantic conventions (`browser.*`, `session.id`, `exception.*`, `http.*`) and W3C `traceparent`, so our output is *indistinguishable from "real" OTel on the wire.* The result reads **9.89 KB gz** against a 15 KB gate — a number anyone can re-run in one command, which is exactly what justifies the hand-roll as *engineering, not laziness.*

**The honest trade-off:** we own an encoder that has to track the OTLP JSON field names precisely (we spot-check them against the spec in unit tests), and we forgo the SDK's auto-instrumentation ecosystem. For a size-constrained RUM agent, that's the right call; for a backend service where 60 KB is nothing, it wouldn't be.

---

## The size gate is a real receipt, not a slogan

`size-limit` runs on the built IIFE bundle (the worst case) and *fails* the build over 15 KB. It's wired into `scripts/verify.sh`, and a GitHub Actions workflow ships ready in `.github/workflows/`. This is worth an honest footnote the audit made us add: for most of the build the gate ran *locally*, not in hosted CI (there wasn't even a git repo yet), so we say "size-gated in `verify.sh`, CI workflow included and live once the repo is public" rather than the overclaim "CI-gated." The gate is real; where it runs is stated plainly. (See [06-bug-hunt.md](06-bug-hunt.md) for the packaging-audit lesson.)

---

## Why Go, and why re-emission

The spec mandated Go for the symbolicator, and it's a good fit: a single static binary is the whole "small service." We use the mature `github.com/go-sourcemap/sourcemap` resolver, and store maps on the filesystem keyed `store/<service>/<version>/<basename>.map` with an in-memory index — a deliberate deviation from a suggested SQLite store, because SQLite adds cgo/dep weight and buys nothing at this scale (and the layout migrates trivially).

The choice that *matters*, though, isn't the language — it's **re-emission over UI-patching.** A UI plugin that prettifies stacks in a tooltip would be a demo trick. Instead the symbolicator re-emits the log with the readable frames as *attributes* (`stack.symbolicated=true`, `error.group_id`), so they become queryable, alertable, and groupable in the stock SigNoz UI. That's product thinking, and it's the real answer to issue #5494.

---

## Privacy and cardinality are part of the stack, not a bolt-on

Two disciplines are enforced *in code*, not in a README paragraph:

- **One admission gate.** Every event passes through `admit()`, which applies consent, DNT, kill switch, sampling, and rate caps in one choke point — so no signal type can bypass policy. The PII scrubber is default-on (emails, tokens, 7+-digit runs redacted; input values never captured). This is why the live "type a secret, grep all of ClickHouse" test comes back with zero hits.
- **The cardinality hard-guard.** The metric encoder *rejects* `session.id`/`user.pseudo_id` on histogram data points — it throws in dev, drops in prod, and a unit test asserts the guard. ClickHouse cardinality is a product feature here, not an ops afterthought. (A sibling project found we'd left a *carve-out* in this principle — the full story is Bug F-024 in [06-bug-hunt.md](06-bug-hunt.md) — and the fix was to delete the exception so the guard covers *every* instrument.)

---

## The testing strategy (sketch)

Four layers, the first three offline-first:

1. **SDK unit tests** (vitest + happy-dom): session generation/rotation; the scrubber (emails, tokens, digit runs, allowlist, DNT/consent halt); route templating; traceparent format + origin allowlist; error→log mapping; batching, drop-oldest bound, rate caps, sampling; the **cardinality-guard rejection test**; and OTLP JSON encoder shape checks against the spec's field names.
2. **Symbolicator golden tests** (`go test`): a committed minified bundle + `.map` fixture (generated once with esbuild, committed byte-for-byte); assert the minified frame resolves to the exact original `file:line:function`; passthrough on unknown release; fingerprint stability.
3. **Viewer + CLI + smoke**: happy-dom tests that feed the analyst viewer *hostile* query responses and assert XSS-inertness; a CLI upload against a mock server; and `scripts/verify.sh`, which builds everything, runs all tests, runs the size gate, boots the webshop, and curls it. Current tally: **83 SDK + 9 CLI + 3 viewer + Go golden tests**, all green, in about a minute.

4. **Real browsers** (`scripts/crossbrowser/smoke.py`): a Playwright grid that drives a full session — page load, browse, add-to-cart, search, checkout, break-the-cart, rage burst, privacy probe — in **Chromium, Firefox, and WebKit (the Safari engine)**, first in console-exporter mode, then in OTLP mode with per-engine query-back into SigNoz. Every core feature behaves identically on all three, and no SDK change was needed to get there (`assets/live-crossbrowser-verification.md`).

**Honest trade-off:** what is still *not* built is long-task perf attribution and 1000-events/min load suites — documented, not run. And two signals stay Chromium-only by browser limitation, not by choice: **CLS and long-task attribution**, because Firefox and WebKit expose no `layout-shift` / `longtask` entry types; the SDK degrades gracefully rather than faking them.

---

## Related

- [01-how-it-works.md](01-how-it-works.md) — where each component runs in the pipeline.
- [02-signoz-deep-dive.md](02-signoz-deep-dive.md) — the SigNoz APIs the OTLP layer targets.
- [../DOCS.md](../DOCS.md) — the full monorepo layout, setup paths, and edge-case inventory.
- [04-faq/honest-limits-what-we-dont-claim.md](04-faq/honest-limits-what-we-dont-claim.md) — where these trade-offs bite.
