# Design Goals

**In one line:** GLASSPANE takes the widest honest read of "observe anything with SigNoz" — it unlocks a whole telemetry category SigNoz is missing (the frontend) rather than adding one more backend-shaped source — and it commits, up front, to naming where that ambition can fail.

---

## ELI10

You can make an observability tool a little better by pointing it at one more thing — a coffee machine, a Discord bot, a game server. Useful, but small. Or you can give it a sense it never had at all. SigNoz could see everything a *server* did and nothing a *person* did. GLASSPANE is the missing sense: the user's finger, the slow page, the click that did nothing, the JavaScript error before the API call — turned into the same kind of telemetry SigNoz already understands.

---

## The bet

Most integrations bridge one niche source into an observability backend. GLASSPANE bridges an entire missing signal class and makes it *native* to SigNoz's existing surfaces. Two design targets follow from that:

1. **Potential leverage.** Adding frontend RUM is the difference between "a new thing to monitor" and "the leg of the stack SigNoz has been missing since it started." Every commercial competitor (Datadog RUM, Grafana Faro, Sentry, New Relic Browser) has a browser story; a self-hosted OpenTelemetry stack did not. That is a real gap, not a demo.
2. **Depth over breadth of features.** Because the data is standards-clean OpenTelemetry, it doesn't light up one panel — it flows through *every* SigNoz surface: ingestion → traces → logs → metrics → dashboards → alerts → funnels → query API. The design goal is to make frontend data a first-class citizen everywhere, not a bolted-on console.

---

## The one objection worth pre-empting: "RUM isn't novel"

It's the sharpest thing anyone can say, so it's worth answering first.

> "Datadog, Sentry, Faro all have RUM. What's actually new here?"

The honest answer: the novelty is not inventing RUM. It's **making frontend data a first-class citizen of SigNoz's *existing* surfaces** in ways current RUM products do not:

- Frontend spans that are the **root of the backend distributed trace** — Faro writes to Loki/Tempo and does *not* join into your OTel backend trace the way GLASSPANE does (one `trace_id`, click → SQL).
- **Trace funnels** — a SigNoz feature almost nobody uses — applied to *frontend* page-flow spans nobody expected to funnel.
- Symbolicated errors as **queryable ClickHouse telemetry**, so error grouping, alerting, and "symbolication gap" panels work in the plain SigNoz UI, not a separate error console.

The interesting thing in an open-ended integration is the surprising *combination*, not a never-before-seen primitive.

---

## The two things that decide everything

GLASSPANE's ambition rests on two capabilities that either work or the whole cross-tier story collapses. Both are front-loadable — you can prove or disprove them in an afternoon of throwaway code, before committing a week to an SDK:

- **The browser can reach the collector.** By default the browser → OTLP POST is blocked by CORS (a preflighted, non-simple request carrying `traceparent`). It's fixed by opening the collector's `cors.allowed_origins` / `allowed_headers`; the fallback is a small CORS-terminating proxy.
- **It's really *one* trace, not two.** The backend must *continue* the browser's trace rather than start a fresh root — which needs correct W3C `traceparent` propagation, an instrumented backend, and `propagateTraceHeaderCorsUrls` allowlisting. GLASSPANE asserts this with a test that fires one fetch, captures the browser `trace_id`, queries SigNoz for the backend span, and checks the ids match and the browser span is the root.

A risk you can retire on day one is a very different animal from one that surfaces late.

---

## Where the design can fail (and the guardrails)

- **SDK bloat past the size budget** → a `size-limit` gate fails the build past 15 KB gz (it currently sits around 9.89 KB).
- **Cardinality blow-up** if `session.id` leaks onto a histogram label → a hard guard rejects high-cardinality ids at the metric boundary, with a regression test. (A carve-out that once allowed `session.id` on a *counter* was itself a bug — see [06-bug-hunt.md](06-bug-hunt.md).)
- **Scope explosion** → session replay is explicitly out of scope; rage/dead clicks buy most of the "what frustrated the user" value at a fraction of the bundle and privacy cost. The cut list is written down before it's needed, so cutting under pressure is a decision, not a panic.
- **Partial coverage under ad-blockers** → some blockers will drop the OTLP POST; GLASSPANE degrades gracefully (bounded drop-oldest queue, never a page crash) and does not try to evade blockers, which would betray the privacy-first stance.

---

## Why it matters

- **Honesty is a feature.** Stating the limits and the two make-or-break capabilities out loud is more credible than a frictionless feature tour that hides them.
- **The ceiling justifies the ambition** precisely because the risk is front-loadable — you know early whether the hero demo is alive.
- **It's a durable contribution.** This is the obvious `signoz-browser` community package, not a one-off — a category SigNoz genuinely lacks.

---

## Related

- [00-the-big-picture.md](00-the-big-picture.md) — why GLASSPANE exists and the click→DB thesis.
- [01-how-it-works.md](01-how-it-works.md) — the pipeline, click to database.
- [04-faq/hard-questions-answered.md](04-faq/hard-questions-answered.md) — the full adversarial Q&A.
