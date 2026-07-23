# The Big Picture — why GLASSPANE exists

**In one line:** GLASSPANE gives SigNoz the one thing it's completely missing — the frontend — with a single script tag that turns real user sessions into standards-clean OpenTelemetry, stitches a browser click into the same trace as the backend SQL it caused, and turns minified error garbage back into readable source.

---

## ELI10

Imagine a security camera system that watches your whole shop — the storeroom, the loading dock, the back office — but has *no cameras at the front door where the customers actually are.* You can see the boxes moving in the warehouse, but you can't see the person who walked in, got confused, and left.

SigNoz is that camera system. It's brilliant at watching *servers* — databases, APIs, the machines in the back. But it has never been able to see the part where a real human sits in front of a web page, clicks a button, and waits. GLASSPANE is the camera you bolt onto the front door. One little script tag, and suddenly SigNoz can see the customer's actual finger — and follow it all the way back to the slow database query that made them wait.

---

## The problem, in plain words

Every observability platform worth anything has a *frontend* story — Datadog RUM, Grafana Faro, Sentry, New Relic Browser. "RUM" means **Real User Monitoring**: watching what actually happens in a real person's browser — how fast the page loaded, what they clicked, what errored, how long they waited for the API.

SigNoz has traces, logs, metrics, dashboards, and alerts — but its telemetry *starts at the load balancer.* Everything before that (the browser, the click, the network round-trip the user actually felt) is invisible. So teams that love SigNoz for their backend end up **also paying for Datadog RUM** just to see the browser. Free, self-hosted SigNoz for the back; an expensive second bill for the front.

And it stings in a specific, upvoted way: SigNoz's **most-upvoted frontend feature request, issue #5494**, is sourcemap support — because when a JS error reaches SigNoz today it looks like `t.map is not a function at shop.min.js:1:29`, which tells an engineer nothing. Over 100 upvotes of people asking for the frontend to be legible.

So the real problem is: **SigNoz is missing an entire signal category, and its own community has been asking for the frontend for years.**

---

## The market gap we aimed at

"Observe anything with SigNoz" is a deliberately open brief. The obvious read is "point SigNoz at one more weird backend-shaped thing": a coffee machine, a 3D printer, a Discord bot, a trading bot. Each is *one datapoint.*

We read it the opposite way. "Observe anything" — so we chose **the users themselves.** Not one more device; the whole missing *category.* Every SigNoz-using web team is a potential user. #5494 is top-five upvoted. And almost nobody instrumenting a new source would even *have* frontend spans, let alone stitch them into backend traces. The gap wasn't "a cooler gadget" — it was "the product category SigNoz doesn't have."

(How we did that positioning research — reading all 22 official idea cards and deciding to unlock a category instead of implementing a card — is in [05-why-we-built-it-this-way.md](05-why-we-built-it-this-way.md).)

---

## Why *we* chose it

Three reasons, in order:

1. **It's a felt, upvoted pain with a real bill attached.** "Teams pay Datadog RUM alongside free SigNoz just for this" is a sentence an engineer who runs a web team feels in their wallet. And #5494 gives us a specific, countable community ask to answer with shipping code.

2. **The hero beats are visceral and impossible to fake.** Two moments: *the stitched trace* — one `trace_id` that starts at a user's finger (`user.click`) and ends in a 2.5-second backend `SELECT`, all in one SigNoz waterfall; and *the symbolication flip* — a useless `t.map is not a function` becoming `renderItems (src/cartlist.js:7:22)` right in SigNoz. You can *see* both in one screen. (More in [01-how-it-works.md](01-how-it-works.md).)

3. **It let us go deeper into SigNoz than the showcase cards themselves.** Because our data is just clean OpenTelemetry, we could put frontend spans into SigNoz's *own* advanced surfaces — trace funnels, NOT-EXISTS queries (a "broken-stitch detector"), `hasAll` feature-flag debugging, release correlation. Faro doesn't stitch sessions into OTel backend traces; Sentry isn't OTel-native. GLASSPANE is standards-pure *and* deeper into SigNoz's query surface than the rubric asked for.

![One trace, the whole story: a browser click, the fetch carrying a traceparent header, and the backend work joined as a single trace instead of two disconnected halves.](../assets/illustrations/01-one-trace-whole-story.png)

---

## The one-paragraph version

GLASSPANE is browser Real User Monitoring for SigNoz. A single `<script>` tag (a hand-rolled OTLP SDK, **9.87 KB gzipped** versus 40–60 KB for the official OTel JS SDK) turns page loads, clicks, fetches, JS errors, and Web Vitals into standards-clean OpenTelemetry — Web Vitals as metrics, sessions as traces, errors as logs. Because the SDK injects a W3C `traceparent` on every fetch, **a user's click becomes the *root* of the same distributed trace the backend continues** — one `trace_id` from finger to SQL. A Go symbolicator re-emits minified error logs with readable, *queryable* stack frames (answering SigNoz issue #5494), and an importable dashboard/alert pack plus a session-timeline viewer sit on top. Every claim was live-verified against a real SigNoz v0.132.2 stack — and that verification even found and fixed a pre-existing platform bug that had silently broken every percentile query on the instance. The thesis: everyone else points SigNoz at one more thing; GLASSPANE gives it the whole category it's missing — the frontend, as a first-class citizen of every SigNoz surface.

---

## Why it matters

- **The money shot is a single trace across two services.** "SigNoz has never seen above the load balancer before. This is a user's finger." You see the whole journey in one waterfall.
- **It closes a real, upvoted issue.** #5494 isn't a hypothetical; it's 100+ people, answered with telemetry you can query and alert on.
- **It's honest and self-diagnosing.** The demo shop even reports "trace stitched: true" on every checkout, and a dashboard panel finds *its own* broken stitches. Honesty as a feature (see [04-faq/honest-limits-what-we-dont-claim.md](04-faq/honest-limits-what-we-dont-claim.md)).

---

## Related

- [01-how-it-works.md](01-how-it-works.md) — the pipeline, click to database.
- [02-signoz-deep-dive.md](02-signoz-deep-dive.md) — every SigNoz gotcha we found (CORS, the UDF bug, schema drift).
- [05-why-we-built-it-this-way.md](05-why-we-built-it-this-way.md) — how we decided to unlock a category, not implement a card.
- [04-faq/hard-questions-answered.md](04-faq/hard-questions-answered.md) — the hard questions, answered.
