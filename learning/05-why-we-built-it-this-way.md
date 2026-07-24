# The Research Story — how we decided to unlock a category, not implement a card

**In one line:** We read all 22 official idea cards, noticed the open track was full of "point SigNoz at one more gadget" ideas, and made the contrarian bet — unlock the whole *missing category* (the frontend) instead of implementing any single card — then pre-empted the one objection that bet invites.

## ELI10

Before building, we looked at what everyone else would build. The open track basically said "observe something weird — a coffee machine, a Discord bot, a trading bot." We realized: if everyone brings one clever gadget, the way to stand out isn't a *cooler* gadget — it's to bring the thing SigNoz is *missing entirely.* So we didn't pick a gadget. We picked the users themselves. This page is the thinking behind that swerve.

---

## Step 1 — read the whole idea board

SigNoz publishes an idea board (22 GitHub issues across five columns). We fetched and read every one. The key observation, the same one all three of our sibling projects turned on: **every official card is a single-*feature* prompt, not a product** — deliberately labeled "inspiration."

The "Build Your Own / Observe anything" column was the most gadget-shaped: Discord/Telegram bots, game servers, IoT fleets, a trading bot, a Backstage/Terraform/Helm ecosystem plugin, a "novel integration" bridging an unsupported source, alert-powered hardware (an LED wired to alert state). Every one of them points SigNoz at *one more backend-shaped thing.*

---

## Step 2 — the contrarian read of "observe anything"

Here's the swerve. "Observe *anything*" — most teams heard "observe one more device." We heard "observe the one thing you *can't* today." And the biggest gap wasn't a device; it was a whole **signal category**: the frontend. SigNoz's telemetry starts at the load balancer; the browser — where real users actually are — is invisible.

So GLASSPANE became the **maximal read** of two cards at once: "Novel integration" (#11670) and "Ecosystem plugin" (#11669). Not one more backend source — the entire missing RUM category. And it had a receipt attached: SigNoz's *own* top-upvoted frontend issue, **#5494** (sourcemap support), 100+ upvotes of people begging for exactly this. We weren't guessing at demand; we were answering a counted ask.

The verdict we wrote down: GLASSPANE is a *category unlock where every Open-End card is just a datapoint.* Where each gadget card is one more thing observed, GLASSPANE is the first-class-citizen treatment of an entire class of things SigNoz had never seen.

---

## Step 3 — find and pre-empt the objection

Good research doesn't just find the strong angle; it finds the *weakness in the strong angle.* Ours was obvious the moment we wrote it down: **"RUM isn't novel — it's a known product category elsewhere"** (Datadog RUM, Sentry, Faro all exist). The Open-End track is judged hardest on *creativity*, and "we built RUM" sounds like a clone.

So the research produced a specific counter, baked into the whole build: creativity here isn't inventing RUM — it's making the frontend a **first-class citizen of SigNoz's *existing* surfaces** in ways no existing RUM does. That means:

- The **stitched trace** — one `trace_id` from browser click to backend SQL. Faro doesn't stitch sessions into OTel *backend* traces; Sentry isn't OTel-native. This is genuinely novel *in SigNoz.*
- **Symbolication as re-emitted telemetry**, not a UI patch — queryable, alertable, groupable in ClickHouse.
- Frontend spans pushed into SigNoz's *deepest* query features — **trace funnels, NOT-EXISTS, `hasAll`, release group-by** — surfaces the showcase-rubric cards themselves flag as things almost no observability tool can do.

The docs open by naming the objection and answering it. Pre-empting "isn't this just Sentry?" is stronger than hoping no one asks.

---

## What the research changed about the build

Three concrete things, all traceable in the shipped product:

1. **We chose depth-into-SigNoz over breadth-of-gadget.** The research said the creativity axis is won by being *deeper into SigNoz's own surfaces* than the rubric asks. So the "extraordinary tier" (funnels on frontend spans, a NOT-EXISTS broken-stitch detector, `hasAll` feature-flag debugging, release correlation) exists *because* the research said that's where a category-unlock earns creativity points — not the SDK alone.

2. **We made privacy and cardinality *provable*, not asserted.** The research flagged that RUM SDKs die on privacy questions and that SigNoz's own engineers fight ClickHouse cardinality daily — so those are exactly where a skeptical engineer looks for rigor. That's why privacy is a *live test* (type a secret, grep ClickHouse, zero hits) and cardinality is a *hard code guard*, not a README paragraph.

3. **We planned the cross-project moment from the start.** The research on "what story a single tool can't tell" pointed straight at the ecosystem: a sibling agent (ARGUS) investigating our *own* telemetry. So GLASSPANE's error-spike alert fires a webhook ARGUS consumes — a use of the whole SigNoz ecosystem a single tool structurally cannot demo.

---

## The anti-copy moats we ended up with

When other RUM-ish projects appear, these are the things a weekend copy can't reproduce:

- **The stitch is hard to fake** — rooting the backend trace in the browser span needs correct W3C propagation + an instrumented backend + collector CORS; a Saturday-night attempt demos two disjoint traces.
- **Symbolication as queryable telemetry** — anyone runs `source-map` in a script; the pipeline that makes readable stacks groupable/alertable in ClickHouse is product thinking.
- **The size-gate receipt** — 9.89 KB vs the 40–60 KB official SDK, re-runnable by anyone.
- **Privacy with a test, not a paragraph.**
- **Cardinality discipline as content** — the detail SigNoz's own engineers will notice.

---

## A note on the commit history

The project was built privately first, then given a fresh, honest, coherent commit history when the public repository was created. The sequence of commits reflects real feature-stage development — LICENSE, then the SDK core, stitching and errors, the symbolicator and CLI, the demo shop, dashboards and the viewer, cross-browser verification, evidence, and this curriculum. Nothing is staged or backdated; honesty applied to the process, not just the product.

---

## Related

- [00-the-big-picture.md](00-the-big-picture.md) — the market gap this research uncovered.
- [02-signoz-deep-dive.md](02-signoz-deep-dive.md) — the deep SigNoz surfaces the "creativity" bet leaned on.
- [design-goals.md](design-goals.md) — what GLASSPANE set out to be, and where the design can fail.
