# How It Works — click to database, step by step

**In one line:** A script tag turns browser events into OpenTelemetry, one gate decides what's allowed to leave, every fetch carries a `traceparent` so the browser click *roots* the backend trace, errors flow through a Go symbolicator that makes stacks readable, and it all lands in SigNoz.

---

## ELI10

Think of GLASSPANE as a tiny, polite reporter who rides along in every visitor's browser. It notices things — "page took 1.2 seconds to load," "they clicked Checkout," "something crashed" — and jots each one on a standard form. Before mailing any form, it runs it past a single bouncer who checks the rules (no private info, is the user okay with this, are we sending too much). The clever trick: when the reporter follows the visitor's click across the network to the shop's back office, it staples a tracking number to it, so the back office's paperwork ends up in the *same folder* as the front-door note. One folder, the whole story.

---

## The whole flow on one page

![The GLASSPANE architecture: the browser SDK emits vitals/sessions/traceparent-stitched fetch spans/errors over OTLP :4318 to the SigNoz ingester and ClickHouse; a Go symbolicator turns minified stacks readable; dashboards/alerts and a session-timeline viewer sit on top via query_range v5.](../assets/illustrations/04-system-architecture.png)

```
 Browser ── @glasspane/browser (≤15 KB gz) ──► OTLP/HTTP :4318 ──► SigNoz / ClickHouse
   │  vitals · sessions · traceparent-stitched fetch spans ·          ▲        │
   │  errors · rage clicks · PII scrub · sendBeacon                   │        │ query_range v5
   └── errors also counted as low-card metrics          symbolicated │        ▼
 CI ── glasspane sourcemap upload ──► Symbolicator (Go) ── logs ─────┘   Session Timeline
                                        (store keyed service+version)        viewer
```

---

## Step 1 — one script tag, auto-init

A page includes one line: `<script src="/glasspane.iife.js" data-endpoint="…" data-app="webshop" data-release="1.4.2">`. The SDK reads those `data-*` attributes and initializes itself — no build step in *your* app. (Or a bundler user calls `Glasspane.init({...})`.) That's the entire integration surface. The whole point of RUM is that it has to be trivially droppable onto any page.

---

## Step 2 — a session, minted privately

The session manager creates a `session.id` (kept in `sessionStorage`, rotating after 30 minutes of idle) and a `user.pseudo_id` (a random UUID in `localStorage` — **never a fingerprint**). These get stamped onto every span and log so you can later reassemble one person's whole journey. Crucially, they go on **no metric labels at all** — a discipline that turns out to matter enormously (see [02-signoz-deep-dive.md](02-signoz-deep-dive.md) and the F-024 story in [06-bug-hunt.md](06-bug-hunt.md)).

---

## Step 3 — capture the four signal types

- **Web Vitals → metrics.** Using Google's `web-vitals` library (LCP, CLS, INP, TTFB, FCP), each becomes an OTLP metric data point with *fixed low-cardinality* labels: `page.route` (templated — see below), `device.type`, `connection.type`.
- **Sessions → traces.** Page-load spans, SPA route-change spans (hooked off the History API), and interaction spans (a click that causes network activity).
- **Errors → logs.** `window.onerror` and `unhandledrejection` become OTel logs at severity ERROR, carrying `exception.type/message/stacktrace` and the release version.
- **fetch / XHR → spans** — the load-bearing one, next.

**Route templating** happens before anything becomes a label: `/order/123` collapses to `/order/:id`. Without this, every order page would mint a new metric series — a cardinality bomb.

---

## Step 4 — the stitch (the money shot)

When the SDK patches `fetch`/`XHR`, it does two things: it creates a client span, and it **injects a W3C `traceparent` header** on requests to allowed origins. That header carries the browser span's trace ID and span ID. An OTel-instrumented backend reads it and *continues the same trace* instead of starting a fresh one.

The result, live from a real Chrome session clicking Checkout:

```
user.click               svc=meridian-web   (ROOT)
└ HTTP POST              svc=meridian-web
  └ POST /api/checkout   svc=meridian-api
    └ checkout.process   svc=meridian-api   (2.50 s)
```

**One trace ID, four spans, two services** — starting at a user's finger and ending in the slow backend span. SigNoz has never seen above the load balancer before; this is the whole point of GLASSPANE in a single waterfall. The demo shop even proves it to itself: the Checkout button reads back "trace stitched: true" when the header made the round trip. Getting the browser span to *root* the backend trace (not two disjoint traces) requires correct W3C propagation + an instrumented backend + collector CORS — which is exactly why it's hard for anyone to fake by Saturday night.

---

## Step 5 — errors become readable (symbolication)

A raw JS error in production reads `t.map is not a function` at `shop.min.js:1:29` — useless. GLASSPANE's answer is a small **Go symbolicator** that sits between the SDK and the collector:

1. Your CI uploads the sourcemap once: `glasspane sourcemap upload --service meridian-web --release 1.4.2 shop.min.js.map`. It's stored keyed by `(service.name, service.version)`.
2. Error logs route through the symbolicator, which resolves the minified frames against the map and **re-emits** the log with `exception.stacktrace.symbolicated = renderItems (src/cartlist.js:7:22)`, `stack.symbolicated = true`, and an `error.group_id` fingerprint.
3. On a miss (no map for that release), it passes the log through flagged `stack.symbolicated = false` — *unsymbolicated beats lost.*

The deep insight: because the readable frames are **ClickHouse attributes, not a UI overlay**, you can group by them, alert on them, and build a "symbolication gaps" panel on `stack.symbolicated = false` — all in the stock SigNoz UI. That's the real answer to #5494: not a tooltip, but *queryable telemetry.*

![Minified garbage in, readable source out: the symbolicator turns a cryptic stack into a real file, line, and function name — as queryable telemetry.](../assets/illustrations/02-garbage-in-source-out.png)

---

## Step 6 — the one gate every event passes through

Every single event — vital, span, log — passes through one choke point, `admit()`, which applies consent, Do-Not-Track, the `?glasspane=off` kill switch, sampling, and rate caps (1000 events/min/session, 5000/session ceiling) in *one place.* No signal type can bypass policy. PII scrubbing is on by default (emails, tokens, 7+-digit runs redacted from URLs/messages/stacks; input values *never* captured at all). This single-gate design is why the privacy story holds up under a live "type a secret, then grep all of ClickHouse for it" test.

---

## Step 7 — delivery, built to never lose the record

Batches flush on size or interval, and `sendBeacon` fires on page unload so the last events survive a navigation. Delivery is defensive: unparsable payloads 400; unresolvable stacks pass through flagged `false`; if the symbolicator is down, logs go *straight to the collector* unsymbolicated rather than being lost. The failure philosophy is one line: **never lose the record.**

---

## Step 8 — land in SigNoz, then assemble

Everything lands in SigNoz's existing surfaces — Services, Traces, Logs, Metrics — with `meridian-web` (the *browser*) sitting right next to `meridian-api`. On top:

- An importable **dashboard pack** (Web Vitals p75, Errors, Sessions & Interactions) and **seeded alert rules** (INP regression, error spike, LCP), imported via SigNoz's Dashboards and `/api/v2/rules` APIs.
- A **Session Timeline viewer**: paste a `session.id`, and it queries `/api/v5/query_range` to reassemble the whole journey (pages, clicks, vitals, errors, fetches) on one screen — the one UI SigNoz can't render natively, because it means stitching *across* traces — with every fetch deep-linking back into SigNoz.

---

## Related

- [00-the-big-picture.md](00-the-big-picture.md) — why this pipeline is the missing category.
- [02-signoz-deep-dive.md](02-signoz-deep-dive.md) — the CORS wall, the UDF bug, dashboard schema drift.
- [03-the-tech-stack.md](03-the-tech-stack.md) — why hand-rolled OTLP, why Go, the size gate.
- [06-bug-hunt.md](06-bug-hunt.md) — the flaky-test privacy bug and the sibling-found label bomb.
