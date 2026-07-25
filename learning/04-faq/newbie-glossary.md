# Newbie Glossary

**In one line:** Every nerdy word in the GLASSPANE docs, explained the way you'd explain it to a smart 10-year-old, with one line tying it back to GLASSPANE.

## ELI10

Grown-ups invented a lot of fancy words for simple ideas. This page un-fancies them. Read any term you bumped into and you'll get a plain picture plus how *we* actually use it. Terms are alphabetical; each ends with **→ in GLASSPANE:** so you always see the real connection.

---

### cardinality
How many *different values* a label can take. Low cardinality (like "device: mobile/desktop") is cheap; high cardinality (like a unique ID per person) explodes into millions of separate data series and wrecks a database.
**→ in GLASSPANE:** a hard guard *rejects* `session.id` on metric labels — high-cardinality IDs go on spans/logs, never on a metric label.

### CLS / LCP / INP / TTFB / FCP (Web Vitals)
Google's standard scores for how a page *feels*: **LCP** = how long till the biggest thing appears, **CLS** = how much stuff jumps around, **INP** = how snappy clicks feel, **TTFB** = time to first byte, **FCP** = first paint.
**→ in GLASSPANE:** the `web-vitals` library measures these and we ship them as OTLP metrics with p75 dashboards against Google's thresholds.

### CORS
A browser safety rule: a web page can only send data to *other* servers that explicitly say "yes, I allow this origin." The server declares it in a config block.
**→ in GLASSPANE:** the SigNoz collector's OTLP receiver must allow the page's origin, or every browser batch is silently dropped — the #1 first-run wall.

### ClickHouse
The very fast database SigNoz stores all its telemetry in.
**→ in GLASSPANE:** symbolicated stacks become ClickHouse *attributes*, so you can query and alert on them — and a mis-configured ClickHouse UDF was the platform bug we found.

### histogram
A metric that records a *distribution* (how many requests fell in each speed bucket) instead of a single number — so you can ask "what's the 75th-percentile latency?"
**→ in GLASSPANE:** Web Vitals go out as delta histograms; asking their percentiles is what exposed the broken `histogramQuantile` UDF.

### OTLP
**OpenTelemetry Protocol** — the standard wire format for shipping traces/metrics/logs to an observability backend.
**→ in GLASSPANE:** the SDK hand-encodes OTLP/HTTP JSON directly (no heavy SDK) and POSTs it to the collector on `:4318`.

### OpenTelemetry (OTel) / semantic conventions
A vendor-neutral standard for describing telemetry, plus agreed-on *names* for common attributes (`http.method`, `exception.message`, `session.id`).
**→ in GLASSPANE:** we emit only OTel semantic-convention names, so our browser data is indistinguishable from "real" OTel on the wire and works on any OTel backend.

### PII / scrubbing
**PII** = Personally Identifiable Information (emails, card numbers, tokens). **Scrubbing** = removing it before it leaves.
**→ in GLASSPANE:** scrubbing is default-on (redacts emails, tokens, 7+-digit runs) and input values are never captured at all — proven by a live "type a secret, grep ClickHouse" test.

### query_range (v5)
SigNoz's API for asking "give me this data over this time window," version 5.
**→ in GLASSPANE:** the Session Timeline viewer calls `/api/v5/query_range` to reassemble one person's whole journey across traces.

### rage click / dead click
A **rage click** is several fast clicks on the same spot (a frustrated user); a **dead click** is a click that does nothing.
**→ in GLASSPANE:** simple heuristics (no ML) turn these into spans and a heatmap panel — a real repro is 1 rage + 6 dead spans on the do-nothing "Track my order" button.

### RUM
**Real User Monitoring** — watching what actually happens in real people's browsers (load speed, clicks, errors), as opposed to a synthetic robot test.
**→ in GLASSPANE:** GLASSPANE *is* RUM for SigNoz — the whole frontend category SigNoz was missing.

### session.id / user.pseudo_id
**session.id** = a random tag for one visit (dies with the tab, rotates after 30 min idle). **user.pseudo_id** = a random tag for the browser (never a fingerprint).
**→ in GLASSPANE:** both are stamped on every span and log so you can reassemble a journey — but never on a metric label.

### sendBeacon
A browser API for reliably sending a last little bit of data *as the page is closing*, when a normal fetch would be killed.
**→ in GLASSPANE:** the SDK flushes queued events via `sendBeacon` on page unload, so the last events survive a navigation.

### sourcemap
A file that maps minified/mangled production JavaScript back to the original source lines — the "decoder ring" for a compressed bundle.
**→ in GLASSPANE:** CI uploads sourcemaps to the symbolicator so `shop.min.js:1:29` becomes `renderItems (src/cartlist.js:7:22)`.

### span / trace / trace_id
A **trace** is the full journey of one request; a **span** is one step; the **trace_id** is the shared tag that ties all the spans of one journey together.
**→ in GLASSPANE:** the hero demo is one `trace_id` whose spans span two services — a browser click and a backend query, one journey.

### symbolication
Turning a minified, unreadable stack trace back into readable file/line/function names using a sourcemap.
**→ in GLASSPANE:** the Go symbolicator does this and *re-emits* the log with readable frames as attributes — the real answer to SigNoz issue #5494.

### traceparent (W3C Trace Context)
A standard HTTP header that carries a trace's ID from one service to the next, so they join the *same* trace instead of starting new ones.
**→ in GLASSPANE:** the SDK injects `traceparent` on every fetch, which is exactly what makes the browser click *root* the backend trace.

### UDF (user-defined function)
A custom function you teach a database, loaded from a config file.
**→ in GLASSPANE:** SigNoz's `histogramQuantile` is a ClickHouse UDF; a wrong config glob meant it had *never loaded* — the platform bug our live verification caught.

### issue #5494
SigNoz's most-upvoted frontend feature request: sourcemap support so browser errors are readable.
**→ in GLASSPANE:** the symbolicator answers it directly — as queryable telemetry, not a UI patch.

---

## Related

- [hard-questions-answered.md](hard-questions-answered.md) — the FAQ that uses all these terms.
- [honest-limits-what-we-dont-claim.md](honest-limits-what-we-dont-claim.md) — the honest boundaries.
- [../01-how-it-works.md](../01-how-it-works.md) — the terms in action across the pipeline.
- [../02-signoz-deep-dive.md](../02-signoz-deep-dive.md) — deeper on CORS, the UDF, and query_range.
