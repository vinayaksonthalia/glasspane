# SigNoz Deep Dive — everything building GLASSPANE taught us about SigNoz

**In one line:** Getting browser telemetry into SigNoz meant clearing a CORS wall, discovering a ClickHouse UDF that had *never loaded*, fixing four kinds of dashboard schema drift the docs never mentioned, and learning that "valid JSON" and "the ruler actually evaluates this" are different universes.

---

## ELI10

SigNoz is like a huge, powerful kitchen someone else built. To cook our new dish (browser data) in it, we had to learn where the oven door sticks, which burner was never actually connected to gas, and which recipe cards were written but never test-cooked. This is our list of the kitchen's quirks — including the one where we found a burner that had been broken since the day the kitchen opened, and nobody had noticed because nobody had tried to use it until us.

---

## The surfaces GLASSPANE uses

Browser data touches *every* SigNoz surface, which is a big part of the "Best Use of SigNoz" story:

| Surface | What GLASSPANE does | API |
|---|---|---|
| **Ingestion** | browser → OTLP/HTTP JSON | collector OTLP HTTP receiver `:4318` |
| **Traces** | stitched click→backend traces | native |
| **Logs** | errors + symbolicated re-emission | native |
| **Metrics** | Web Vitals histograms | native |
| **Dashboards** | 3-pack import | Dashboards API |
| **Alerts** | seeded rules | `POST /api/v2/rules` |
| **Query** | session assembly in the timeline viewer | `/api/v5/query_range` |

Now the quirks, in the order they cost us time.

---

## Gotcha 1 — CORS is the very first wall (and failures are silent)

Browsers **preflight** cross-origin POSTs. A stock SigNoz collector has no `cors` block on its OTLP HTTP receiver, so *every browser batch dies at the preflight* — and the browser drops it. Before we hardened the SDK, this failed *silently* unless you set `debug:true`. You'd instrument a page, see nothing in SigNoz, and have no idea why.

The fix is one config block on the collector's OTLP HTTP receiver:

```yaml
receivers:
  otlp:
    protocols:
      http:
        cors:
          allowed_origins: ["http://localhost:3333"]
          allowed_headers: ["*"]
```

Two lessons: **(1)** browser→collector always needs CORS configured for the page origin — it's a one-line prerequisite, but it *is* a prerequisite; **(2)** a silent drop is a UX crime, so the SDK now `console.warn`s once on the first dropped batch even without debug mode. That warning is the thread a first-time user pulls.

---

## Gotcha 2 — a ClickHouse UDF that had never loaded (the platform bug we found)

This is the best SigNoz story of the build. Every p75 Web Vitals panel returned a **500.** We assumed our query JSON was wrong. It wasn't — a raw ClickHouse query over the buckets worked fine. The SigNoz query logs showed the real error: `UNKNOWN_FUNCTION` on `histogramQuantile`.

SigNoz ships `histogramQuantile` as a **user-defined ClickHouse function**, loaded via a config glob. On this deployment the loader pointed at `'*function.yaml'` — but the mounted file is named `functions.yaml`. *Plural.* The glob never matched, so **the UDF had never loaded, and every histogram-percentile query this instance had ever run had returned a 500** — nobody noticed because nothing before GLASSPANE had queried percentiles from custom histograms.

Fixing the glob revealed a second layer: the UDF declared its `quantile` arg as `Array(Float64)` while SigNoz generates *scalar* calls → `TYPE_MISMATCH`. Changing it to `Float64` (matching upstream's own `custom-function.xml`) and restarting ClickHouse ended it; `SELECT histogramQuantile(...)` returned a number and the p75 panels lit up (p75 LCP of 375 ms on the home route). Both edits carry apply/revert steps in the evidence, and the report is headed upstream. Lesson: **live verification of your feature is also an integration test of the platform** — "it 500s" can mean the platform was never wired for this path, not that you're wrong. This is the kind of bug only the first workload down an untraveled code path can catch.

---

## Gotcha 3 — "valid JSON" is not "the ruler evaluates this" (dashboard schema drift)

Our dashboard pack was written from docs and passed `python -m json.tool` cleanly. Live import then found **four** real problems the docs never mentioned:

1. Empty metric `temporality` / `timeAggregation` makes panels render **0s** (and alerts false-fire).
2. `#SIGNOZ_VALUE` orderBy is **dead in v5.**
3. TEXTBOX dashboard variables need a `selectedValue`.
4. A `targetUnit: ms` threshold against a *unitless* series **false-fires** the alert.

Lesson: **every dashboard/alert JSON needs one live import + one live evaluation before it ships.** Validating the JSON syntactically tells you nothing about whether SigNoz's ruler will actually evaluate it as intended.

---

## Gotcha 4 — the v2 rules API needs a channel even for a disabled rule

SigNoz serves alert rules at `/api/v2/rules`, and the v2 rule body **requires at least one notification channel — even for a rule you create disabled.** This bit us in a shipping-quality way: we'd baked our *local* `argus-webhook` channel into the shipped alert pack, which only exists on this machine. The audit caught it; now the pack ships a **placeholder that `import.sh` resolves at import time.** Lesson: a required-channel field means shipped alert JSON must *parameterize* the channel, never hardwire a machine-local one.

---

## Gotcha 5 — the alert payload is an API contract (the missing `service.name`)

We wired GLASSPANE's error-spike alert to fire a webhook that ARGUS (a sibling agent project) consumes. The first live run came back **DEGRADED** — because our rule aggregated *globally*, so the webhook payload carried no `service.name`, and the investigator had nothing to scope its queries to. Adding `groupBy: ["service.name"]` to the rule's `notificationSettings` fixed it; the next run correctly root-caused the frontend incident. Lesson: **an alert without dimensional labels is a page that says "something, somewhere."** The alert payload is an API contract with whoever consumes it — including another agent.

---

## Gotcha 6 — the funnels REST endpoint returns NaN (use the UI's query shape)

The funnels REST endpoint (`/analytics/overview`) returns `NaN` on v0.132.2 — a platform bug. The UI funnels path works fine. Lesson: if you script against funnels, go through the *UI's* query shape, not the analytics endpoint. (Our checkout funnel on frontend spans is real and shows drop-off numbers — we just built it the way the UI does.)

---

## Gotcha 7 — OpAMP/signup state and the API key ordering

Same platform ordering rule the sibling projects hit: a fresh SigNoz wants a UI account before the API works, and the API key (Settings → API Keys) has to exist before `import.sh` or the timeline viewer's proxy can do anything. Keep it in `.env`, never in code. "No account yet" is a silent failure mode, not an error.

---

## The good part — SigNoz's query surface is deep enough to be a differentiator

Not everything was a wall. Because our data is clean OpenTelemetry, we could push frontend spans into SigNoz's *own advanced query features* — and most teams never touch these:

- **Trace funnels** on frontend spans (product-view → add-to-cart → checkout) with real drop-off.
- **NOT EXISTS** queries as a "broken-stitch detector" — find frontend fetch/error spans with *no* backend trace attached (propagation failures). GLASSPANE self-diagnoses where its own stitching breaks.
- **`hasAll`-style array queries** for feature-flag debugging — `feature_flags CONTAINS 'new-checkout' AND CONTAINS 'express-pay'` isolates "errors only when both flags are on."
- **Group-by release** for Sentry-style "this error started in v1.4.3" correlation.

Lesson: **the deepest "Best Use of SigNoz" move isn't reading one API — it's feeding a new signal category into the platform's most advanced surfaces** and finding they hold up.

---

## Related

- [01-how-it-works.md](01-how-it-works.md) — where each API gets called in the pipeline.
- [06-bug-hunt.md](06-bug-hunt.md) — the UDF bug, the schema drift, and the sibling-found cardinality bomb in full.
- [04-faq/newbie-glossary.md](04-faq/newbie-glossary.md) — CORS, UDF, histogram, cardinality, query_range explained.
- [../DOCS.md](../DOCS.md) — the live-loop commands and the honest asterisks.
