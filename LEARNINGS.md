# LEARNINGS.md — what building GLASSPANE actually taught us

_First-person notes from the build (July 2026).
Written for the next person who joins this codebase.
No marketing voice; the failures are the useful part._

## The one-sentence summary

We built browser RUM for SigNoz — a 9.89 KB SDK, a Go symbolicator, dashboards, a
session viewer — and the biggest lessons were never about the features: they were about
what breaks when you verify everything against a live stack instead of trusting your
own mocks.

## Things that failed, and what the failure taught us

### The flaky test that turned out to be a real privacy bug

Our PII scrubber redacts 7+-digit runs (card numbers, phone numbers). One SDK test went
flaky — sometimes green, sometimes red — and the tempting diagnosis was "flaky test,
retry it." It wasn't. Session UUIDs are random hex; occasionally one contains a 7+ digit
run, and the scrubber was **redacting the middle of our own session ids**, corrupting
the key that joins every signal. The flake rate was just the probability of a digit-heavy
UUID. Fix: SDK-generated ids are scrub-exempt (they're ours, they're random, they carry
no PII). Lesson: a flaky test is a bug whose reproduction rate you haven't understood
yet. The shipped m5-00 screenshot of the era still showed a `82ffc6b9-9ada-[redacted]…`
id — the audit caught it, and the fix crew recaptured it.

### The first E6 iteration came back DEGRADED — because our alert had no service label

The cross-project demo (GLASSPANE's error-spike alert fires → ARGUS investigates) failed
on the first live run: ARGUS reported a degraded investigation because the webhook
payload carried no `service.name` — our rule aggregated globally, so the investigator
had nothing to scope its queries to. Fix: `groupBy: ["service.name"]` in the rule's
notificationSettings. Lesson: **the alert payload is an API contract with whoever
consumes it** — an alert without dimensional labels is a page that says "something,
somewhere." The second run confirmed the real root cause (a frontend deploy calling
`.map()` on a non-array) at 55% confidence, self-flagged below ARGUS's 75%
human-review threshold. We kept both runs in the evidence; the degraded one is the
better story.

### We shipped schema drift in our own dashboard pack

The dashboards JSON was written from documentation and passed `json.tool` validation —
and then live import found four real problems the docs never mentioned: empty metric
`temporality`/`timeAggregation` makes panels render 0s (and alerts false-fire),
`#SIGNOZ_VALUE` orderBy is dead in v5, TEXTBOX variables need `selectedValue`, and a
`targetUnit: ms` threshold against a unitless series false-fires. Lesson: **"valid JSON"
and "the ruler actually evaluates this" are different universes**; every dashboard/alert
JSON needs one live import + one live evaluation before it ships. (Related: SigNoz's v2
rules API requires ≥1 notification channel even for disabled rules — which is also why
the audit's B4 finding existed: we had hardwired our local `argus-webhook` channel into
the shipped pack. Now it's a placeholder that `import.sh` resolves at import time.)

### The histogramQuantile discovery: our live verification found a platform bug

Every p75 Web Vitals panel 500'd. We assumed our queries were wrong; they weren't. In
this SigNoz deployment the ClickHouse UDF config glob was `'*function.yaml'` while the
mounted file is `functions.yaml` — the `histogramQuantile` UDF had **never loaded**, so
every histogram-percentile query on this instance had been broken since day zero, and
nobody had noticed because nothing before GLASSPANE queried percentiles from custom
histograms. Second layer of the same onion: the UDF declared its `quantile` arg as
`Array(Float64)` while SigNoz emits scalar calls → TYPE_MISMATCH after the glob fix.
Lesson: **live verification of your feature is also an integration test of the
platform** — and "it 500s" can mean the platform was never wired, not that you're wrong.
(Apply/revert steps are in assets/live-e2e-m2-stitched-trace.md.)

### The audit found an XSS in our own analyst viewer

The Session Timeline viewer rendered log bodies, attribute values, and stack traces via
template-string `innerHTML` — and every one of those strings is end-user-controlled
(anyone visiting a monitored page can `throw new Error('<img onerror=…>')`). For a
project whose headline is privacy discipline, the analyst-side surface had a textbook
injection hole. Fix: one `esc()` helper on every interpolated string + a happy-dom test
that feeds the real index.html hostile query responses and asserts the payloads render
inert. Lesson: **"attacker-controlled" includes your own telemetry.** RUM pipelines
launder end-user input into internal tools; the viewer is part of the attack surface.

### The recent-sessions query OOM'd ClickHouse — the "never blank" promise died silently

The viewer's empty state promised recent-session links; the backing query was an
unfiltered `session.id EXISTS` group-by over an hour of traces, and on the audit run
ClickHouse answered **500: memory limit exceeded (6.98 GiB)** — which a bare `catch {}`
swallowed. The operator sees nothing exactly where the docs told them to click. Two
lessons: (1) group-by over raw spans needs a narrowing predicate (`name = 'page.load'`
cut the scan to a sliver); (2) **an empty-state promise needs an error state** — silence
is the one UX that's always wrong. The failure line now names the HTTP status.

### What Firefox and WebKit taught us (the cross-browser wave)

We closed the project's biggest honest limitation — "Chrome is the only verified path" —
by building a real Playwright grid (`scripts/crossbrowser/smoke.py`) across Chromium,
Firefox, and WebKit. Three things stood out:

- **The scary-sounding limitation was mostly already solved by discipline.** We braced for
  a week of engine-specific bugs. There were none in the SDK: because we hand-rolled clean
  OTLP and lean on standard `PerformanceObserver`/History/`fetch` APIs, all of
  sessions/spans/stitching/errors/beacon/privacy worked *identically* on all three engines
  the first time, zero code changes, bundle unchanged. The lesson: **standards-clean is a
  cross-browser strategy** — the cheapest portability is the API surface you never
  wrapped. "Chrome-only" had been an untested assumption, not a real boundary.

- **The real gap is one `PerformanceObserver` delta, and honesty beats faking it.** Read
  live, Firefox and WebKit expose neither `layout-shift` (→ CLS) nor
  `longtask`/`long-animation-frame` (→ long-task attribution); Chromium alone has them. So
  CLS and LoAF are genuinely Chromium-only. The right move wasn't to polyfill or pretend —
  it was to *feature-detect and degrade gracefully* (web-vitals already guards `onCLS`; our
  `initVitals` try/catch backs it up) and then **write the exact delta into a support
  matrix** with the `supportedEntryTypes` evidence. A precise "not supported here, here's
  why" is more credible than a green checkmark you can't defend. Bonus: the grid corrected
  our *own* stale assumption — modern WebKit (Safari 16.4+) **does** support LCP; "Safari
  lacks LCP" was folklore.

- **Symbolication is only truly cross-browser if the frame parser is format-agnostic — so
  test it on real engines, not just V8.** The same `TypeError` serializes three different
  ways: V8 `at b (url:line:col)`, SpiderMonkey `b@url:line:col`, JSC `b@url:line:col` with
  *different column offsets*. All three symbolicated to the identical source frame
  (`renderItems src/cartlist.js:7:22`, `stack.symbolicated=true`). That only worked because
  the Go parser already handled both shapes — but we'd never *proven* it until Firefox and
  WebKit threw real stacks at it. Mock stacks are always V8-shaped; the engines are the
  test. (Also: per-engine attribution in SigNoz needs a per-engine tag — we stamped each
  session with a `feature_flags` marker `xbrowser-<runid>-<engine>` so the query-back could
  tell the three apart, since resource `user_agent.original` is on spans but not on the
  low-cardinality metric label set.)

## Setup gotchas (the walls a stranger will hit, in order)

1. **Collector CORS.** Browsers preflight OTLP posts; a stock SigNoz collector has no
   `cors:` block on the OTLP HTTP receiver, so every browser batch dies — and (before
   the fix wave) the SDK dropped them silently unless `debug:true`. This is THE
   first-run wall. The SDK now console.warns once on the first dropped batch, and DOCS
   gives the generic collector-config instruction before the repo-specific path.
2. **OpAMP/signup state.** A fresh SigNoz wants an account before the API works;
   the API key (Settings → API Keys) has to exist before `import.sh`/the viewer proxy
   do anything. Keep it in `.env`, never in code.
3. **Funnels NaN.** The funnels REST endpoint (`/analytics/overview`) returns NaN on
   v0.132.2 — a platform bug; the UI path works fine. If you script against funnels,
   go through the UI's query shape, not the analytics endpoint.
4. **The symbolicator's CWD-relative store.** `./store` resolves against wherever you
   started the binary; start it from the wrong directory and it "loses" every map
   (maps=0, everything passes through unsymbolicated). It now logs the absolute path
   and WARNs loudly when empty. Bit us during the audit; bit me again during the fix
   wave. Pin `GLASSPANE_STORE_DIR`.
5. **Ports don't lie, processes do.** Twice this project debugged "my change didn't
   take" that was actually "an old process still owns :3333." `lsof -iTCP:3333` before
   you doubt your code.

## Design decisions that held up

- **Hand-rolled OTLP JSON instead of the OTel JS SDK.** 9.89 KB gz vs 40-60 KB, and the
  encoder is ~200 lines. The wire format is the stable contract; the SDK is not.
- **One gate (`admit()`) for every event** — consent, DNT, kill switch, sampling, caps
  in one choke point, so no signal type can bypass policy.
- **The cardinality hard-guard** (session ids never on any metric instrument; it *throws*
  in debug). ClickHouse cardinality is a product feature, not an ops afterthought.
- **Symbolication as re-emitted telemetry** rather than a UI trick: readable frames are
  queryable/alertable/groupable in SigNoz because they're attributes, not tooltips.
- **The failure philosophy: never lose the record.** Unparsable payloads 400;
  unresolvable stacks pass through flagged `false`; upstream failures log the full
  payload before answering 200; and (new) if the symbolicator is down the SDK sends
  logs straight to the collector — unsymbolicated beats lost.
- **Self-verifying demo design.** The Checkout button reporting "trace stitched: true"
  means the demo proves its own claim on every click.

## What the audit taught us about packaging (the fix-crew wave)

Almost every audit finding was a **packaging seam, not an integrity seam**: docs
promising an npm package that wasn't published, "CI-gated" with no CI, a local-only
notification channel baked into shipped JSON, screenshots polluted by a sibling
project's artifacts (and one leaking a personal email — scrub your evidence like you
scrub your telemetry). The machinery was honest; the prose reached past it in a few
places. The fix pattern was always the same: **make the words match the receipt, or
build the receipt** (LICENSE added, workflow file shipped, install docs say
"build from source" until publish, channel parameterized, screenshots recaptured
filtered). Cheapest credibility we ever bought.

## The bug a sibling project found (F-024, found by TELELENS)

Our cardinality guard was tested, documented, and wrong — by specification.
NFR-4's original wording allowed `session.id` on **counters** ("high-card OK on
counters, never histograms"), so the SDK dutifully stamped it on
`browser.sessions.count`, and every session minted a brand-new time series.
Nobody on this project noticed, because nothing here *reads* series counts.
TELELENS — the sibling cost profiler, scanning the same live instance for its own
purposes — flagged it as a structural label bomb (its finding F-024: 37 series and
climbing, one per session, confirmed independently via the SigNoz MCP). The lesson
is two lessons:

1. **A carve-out in a principle is a bug waiting for scale.** "No unbounded IDs on
   metric labels" was the principle; "except counters" was convenience. The counter
   exception saved us one `count_distinct` query and cost one series per visitor.
   Fixed by deleting the exception: the guard now covers every instrument, session
   volume comes from the label-free counter, uniqueness from
   `count_distinct(session.id)` over spans — where the id already lives.
2. **Cross-project telemetry review works.** A tool built to find OTHER people's
   waste found ours, in production, with evidence we could reproduce
   (`../telelens/assets/live-scan-m2-evidence.md`). Observability for your
   observability is not a slogan; it's a second pair of eyes with a query engine.

## If you're joining this codebase

Read the `learning/` curriculum and `DOCS.md` first — the most honest
map of the project. Then `bash scripts/verify.sh` (ALL GREEN, offline, ~1 min). Then run
Path 1 in DOCS.md and click "Break the cart" with devtools open. Everything else is
detail.
