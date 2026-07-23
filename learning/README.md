# GLASSPANE — Learning Folder

This folder explains GLASSPANE **twice over**: simply enough for a curious 10-year-old, and precisely enough for a skeptical senior engineer. It's the teaching companion to the product — every claim here is grounded in GLASSPANE's own evidence (the live runs in `../assets/`, the SDK in `../packages/`), verified against the project's real files rather than paraphrased from memory.

Every file follows the same shape: **In one line → an ELI10 analogy → the real mechanics with real examples → honest limits → why it matters → links to related files.** Illustrations are the hand-drawn explainer set in `../assets/illustrations/`.

> **The one-sentence version:** glue one script tag onto a web page; it emits standards-clean OpenTelemetry (Web Vitals as metrics, sessions as traces, errors as logs); the browser span becomes the **root** of the same distributed trace the backend continues — one `trace_id` from click to SQL; a Go symbolicator turns minified stacks readable *as queryable telemetry* (answering issue #5494); and it all lands in SigNoz's existing surfaces. **The frontend, made a first-class citizen of SigNoz.**

---

## How to read it (pick your path)

- **"Explain it like I'm new"** → [00-the-big-picture.md](00-the-big-picture.md) → [01-how-it-works.md](01-how-it-works.md) → [04-faq/newbie-glossary.md](04-faq/newbie-glossary.md).
- **"I'm evaluating this, give me substance fast"** → [00-the-big-picture.md](00-the-big-picture.md) → [04-faq/hard-questions-answered.md](04-faq/hard-questions-answered.md) → [04-faq/honest-limits-what-we-dont-claim.md](04-faq/honest-limits-what-we-dont-claim.md).
- **"How does it actually work?"** → [01-how-it-works.md](01-how-it-works.md) → [02-signoz-deep-dive.md](02-signoz-deep-dive.md) → [03-the-tech-stack.md](03-the-tech-stack.md).
- **"Tell me the story"** → [05-why-we-built-it-this-way.md](05-why-we-built-it-this-way.md) → [06-bug-hunt.md](06-bug-hunt.md).

---

## The map

- **[00-the-big-picture.md](00-the-big-picture.md)** — why GLASSPANE exists: SigNoz's missing frontend category, issue #5494, the market gap, and why we chose it. *For: everyone.*
- **[01-how-it-works.md](01-how-it-works.md)** — the pipeline click-to-database: script tag → session → four signal types → the traceparent stitch → symbolication → the one admission gate → SigNoz. *For: a smart beginner.*
- **[02-signoz-deep-dive.md](02-signoz-deep-dive.md)** — everything SigNoz taught us: the CORS wall, the ClickHouse `histogramQuantile` UDF that had never loaded, dashboard schema drift, the v2 rules channel requirement, and the deep query surfaces (funnels, NOT EXISTS, `hasAll`). *For: engineers.*
- **[03-the-tech-stack.md](03-the-tech-stack.md)** — every choice and the honest trade-off: hand-rolled OTLP (9.87 KB vs 40–60 KB), `web-vitals`, the Go symbolicator, re-emission over UI-patching, and the testing strategy. *For: engineers.*
- **[04-faq/](04-faq/)** — the Q&A trio:
  - [hard-questions-answered.md](04-faq/hard-questions-answered.md) — the hardest questions (vs Sentry/Faro, privacy, ad-blockers, Firefox), answered with evidence.
  - [honest-limits-what-we-dont-claim.md](04-faq/honest-limits-what-we-dont-claim.md) — every known limitation, stated plainly.
  - [newbie-glossary.md](04-faq/newbie-glossary.md) — every jargon term, one plain paragraph each.
- **[05-why-we-built-it-this-way.md](05-why-we-built-it-this-way.md)** — how we decided to unlock a category, not implement a card, and how we pre-empted "isn't this just Sentry?". *For: everyone.*
- **[06-bug-hunt.md](06-bug-hunt.md)** — the war diary: the flaky-test privacy bug, the XSS in our own viewer, the ClickHouse OOM, the platform UDF bug, and the label bomb a sibling project found in us. *For: engineers.*

---

## The five-line cheat sheet

1. **Capture** — OTel-JS-style browser instrumentation + `web-vitals` + error hooks turn user actions into spans/metrics/logs, through one admission gate.
2. **Deliver** — batch, scrub PII, POST **OTLP/HTTP JSON :4318** through the collector's **CORS** wall; `sendBeacon` on unload.
3. **Stitch** — inject W3C **`traceparent`** so the browser span *roots* the backend's trace — one `trace_id`, click→SQL (the money shot).
4. **Symbolicate** — a Go service applies uploaded sourcemaps and re-emits readable error logs as queryable telemetry (answering **#5494**).
5. **Land** — everything lands in SigNoz's existing traces/logs/metrics/dashboards/alerts/funnels — frontend data as a first-class citizen.

---

## One more doc

- **[design-goals.md](design-goals.md)** — what GLASSPANE set out to be and the bets behind it: the highest-leverage read of "observe anything," why the integration depth (not the RUM category) is the novelty, and where the design could fail. *For: everyone.*
