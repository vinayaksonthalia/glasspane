# Bug Hunt — the war diary

**In one line:** Every real bug we hit building GLASSPANE — a flaky test that was a privacy bug, an XSS in our own analyst tool, a query that OOM'd ClickHouse, a SigNoz UDF that had never loaded, and a label bomb a *sibling project* found in us — each with symptom → hunt → root cause → fix → lesson.

## ELI10

The useful part of a project isn't the shiny demo; it's the list of walls and how we got through each one. Some of these bugs were ours. One was SigNoz's, hiding since the day the instance booted. And one was found *by a different project entirely*, scanning the same server for its own reasons. Here's the whole diary.

---

## Bug 1 — the flaky test that was really a privacy bug

- **Symptom:** One SDK test went flaky — sometimes green, sometimes red. The tempting diagnosis: "flaky test, just retry it."
- **The hunt:** We looked at *when* it went red instead of retrying. The failures correlated with certain session IDs.
- **Root cause:** Our PII scrubber redacts 7+-digit runs (card and phone numbers). Session UUIDs are random hex, and *occasionally one contains a 7+-digit run* — so the scrubber was **redacting the middle of our own session IDs**, corrupting the key that joins every signal. The flake rate was just the probability of a digit-heavy UUID.
- **The fix:** SDK-generated IDs are now scrub-exempt (they're ours, random, and carry no PII).
- **Lesson:** **A flaky test is a bug whose reproduction rate you haven't understood yet.** The "flake" was a real, if rare, data-corruption bug. (An old screenshot even showed a `…9ada-[redacted]…` session ID — the audit caught it, the fix crew recaptured it.)

---

## Bug 2 — every percentile panel 500'd (a SigNoz platform bug we found)

- **Symptom:** Every p75 Web Vitals panel returned a 500. Then a percentile panel *unrelated* to GLASSPANE 500'd too.
- **The hunt:** We assumed our dashboard JSON was wrong (reasonable — it *had* been wrong that day; see Bug 4). But a raw ClickHouse query over the buckets worked fine. The SigNoz query logs showed the real error: `UNKNOWN_FUNCTION` on `histogramQuantile`.
- **Root cause:** SigNoz loads `histogramQuantile` as a ClickHouse UDF via a config glob. On this deployment the glob was `'*function.yaml'` while the mounted file is `functions.yaml` — *plural.* The glob never matched, so **the UDF had never loaded, and every histogram-percentile query on the instance had 500'd since day zero.** Nobody noticed because nothing before GLASSPANE queried percentiles from custom histograms. A second layer surfaced after the glob fix: the UDF declared its `quantile` arg as `Array(Float64)` while SigNoz emits scalar calls → `TYPE_MISMATCH`.
- **The fix:** correct the glob; change the arg type to `Float64` (matching upstream's `custom-function.xml`); restart ClickHouse. p75 panels lit up (p75 LCP 375 ms). Apply/revert steps in `assets/live-e2e-m2-stitched-trace.md`; report headed upstream.
- **Lesson:** **Live verification of your feature is also an integration test of the platform** — "it 500s" can mean the platform was never wired for this path, not that you're wrong.

---

## Bug 3 — an XSS in our own analyst viewer

- **Symptom:** None visible — the audit found it by reading the code.
- **The hunt:** The Session Timeline viewer rendered log bodies, attribute values, and stack traces via template-string `innerHTML`.
- **Root cause:** Every one of those strings is **end-user-controlled** — anyone visiting a monitored page can `throw new Error('<img onerror=…>')`. For a project headlined on privacy discipline, the analyst-side surface had a textbook injection hole.
- **The fix:** one `esc()` helper on every interpolated string, plus a happy-dom test that feeds the real `index.html` hostile query responses and asserts the payloads render inert.
- **Lesson:** **"Attacker-controlled" includes your own telemetry.** A RUM pipeline launders end-user input into internal tools; the viewer is part of the attack surface.

---

## Bug 4 — schema drift we shipped in our own dashboard pack

- **Symptom:** Panels rendered 0s; one alert false-fired; the JSON was "valid."
- **The hunt:** Live import (not `json.tool`) surfaced four distinct problems.
- **Root cause:** four kinds of drift the docs never mentioned — empty metric `temporality`/`timeAggregation` renders 0s (and false-fires alerts); `#SIGNOZ_VALUE` orderBy is dead in v5; TEXTBOX variables need `selectedValue`; a `targetUnit: ms` threshold against a unitless series false-fires.
- **The fix:** correct each field; add a live import + live evaluation as a shipping gate.
- **Lesson:** **"Valid JSON" and "the ruler actually evaluates this" are different universes.** Every dashboard/alert JSON needs one live import + one live evaluation before it ships. (Related: the v2 rules API needs ≥1 channel even for a disabled rule — which is why we'd hardwired a local `argus-webhook` channel into the pack; now it's a placeholder `import.sh` resolves.)

---

## Bug 5 — the "never blank" empty state died silently (ClickHouse OOM)

- **Symptom:** The viewer's empty state promised recent-session links; on the audit run, the operator saw *nothing* exactly where the docs said to click.
- **The hunt:** The backing query was an unfiltered `session.id EXISTS` group-by over an hour of traces.
- **Root cause:** two bugs stacked. (1) The group-by over raw spans made ClickHouse answer **500: memory limit exceeded (6.98 GiB).** (2) A bare `catch {}` swallowed the error, so the promise failed *silently.*
- **The fix:** add a narrowing predicate (`name = 'page.load'` cut the scan to a sliver); surface the HTTP status in the failure line.
- **Lesson, doubled:** a group-by over raw spans needs a narrowing predicate; and **an empty-state promise needs an error state** — silence is the one UX that's always wrong.

---

## Bug 6 — the label bomb a *sibling project* found in us (F-024)

- **Symptom:** Nothing, on our side — nothing in GLASSPANE *reads* series counts, so we never saw it.
- **The hunt:** TELELENS — the sibling cost profiler built next door — scanned the *same live SigNoz instance* for its own purposes and flagged our metrics as a structural label bomb (its finding F-024): 37 time series and climbing, one per session, on `browser.sessions.count`, confirmed independently via the SigNoz MCP.
- **Root cause:** Our cardinality guard was tested, documented, and **wrong by specification.** The original NFR wording allowed `session.id` on *counters* ("high-card OK on counters, never histograms"), so the SDK dutifully stamped it on `browser.sessions.count` — and every session minted a brand-new time series.
- **The fix:** delete the carve-out. The guard now covers *every* instrument; session volume comes from the label-free counter, and uniqueness from `count_distinct(session.id)` over spans — where the ID already lives. Regression test added.
- **Lesson, doubled:** **(1)** a carve-out in a principle is a bug waiting for scale — "no unbounded IDs on metric labels" was the principle; "except counters" was convenience that cost one series per visitor; **(2)** **cross-project telemetry review works** — a tool built to find *other people's* waste found ours, in production, with reproducible evidence.

---

## Bug 7 — the cross-project alert came back DEGRADED (no `service.name`)

- **Symptom:** The cross-project demo (GLASSPANE's error-spike alert → ARGUS investigates) failed on its first live run: ARGUS reported a **degraded** investigation.
- **Root cause:** Our alert rule aggregated *globally*, so the webhook payload carried no `service.name`, and the investigator had nothing to scope its queries to.
- **The fix:** `groupBy: ["service.name"]` in the rule's `notificationSettings`. The second run confirmed the real root cause (a frontend deploy calling `.map()` on a non-array) at 55% confidence, self-flagged below ARGUS's 75% threshold.
- **Lesson:** **The alert payload is an API contract with whoever consumes it** — an alert without dimensional labels is a page that says "something, somewhere." (We kept *both* runs in evidence; the degraded one is the better story.)

---

## Bug 8 — the packaging audit (words that reached past the receipt)

- **Symptom:** A fresh-eyes audit found the install surface was *fictional today*: `npm i @glasspane/browser` unpublished, `glasspane init` printing an unpkg URL that 404s, no LICENSE despite every manifest claiming MIT, and "CI-gated" in three docs with no CI (not even a git repo). Plus several screenshots polluted with a sibling project's artifacts — one leaking a personal email.
- **Root cause:** Almost every finding was a **packaging seam, not an integrity seam** — the machinery was honest; the prose reached past it in a few places.
- **The fix:** the same pattern every time — **make the words match the receipt, or build the receipt.** LICENSE added; the CI workflow file shipped; install docs say "build from source until publish"; the notification channel parameterized; screenshots recaptured filtered ("scrub your evidence like you scrub your telemetry").
- **Lesson:** For a discipline-headlined product, an overclaim in the *docs* is as costly as a bug in the *code.* Aligning claim and receipt was the cheapest credibility we bought.

---

## The setup gotchas (the walls a stranger hits, in order)

Not bugs so much as sharp edges, kept here as the field guide: **(1)** collector CORS — the #1 first-run wall, now with a one-time console warning; **(2)** OpAMP/signup state — the API key must exist before `import.sh` or the viewer proxy work; **(3)** the funnels REST endpoint returns NaN (use the UI's query shape); **(4)** the symbolicator's CWD-relative store — start it from the wrong directory and it "loses" every map (pin `GLASSPANE_STORE_DIR`); **(5)** "ports don't lie, processes do" — twice we debugged "my change didn't take" that was really "an old process still owns :3333."

---

## The meta-lesson

Look at the pattern: Bugs 2, 4, and 5 were all the same shape — **the live platform disagreed with what our JSON/queries assumed**, and only *live import + live evaluation* caught it. Bugs 1, 3, and 6 were the same shape *turned inward* — our own privacy/discipline principles had gaps that only showed up under real (or adversarial, or cross-project) scrutiny. And Bug 8 was that shape applied to our *words.* The recurring lesson of the whole build: **mock tests never mark anything done.** Every claim had to be exercised against the real stack — which is exactly how the platform bug, the privacy bug, and the sibling-found label bomb all surfaced.

---

## Related

- [01-how-it-works.md](01-how-it-works.md) — the pipeline these bugs live in.
- [02-signoz-deep-dive.md](02-signoz-deep-dive.md) — the platform gotchas (Bugs 2, 4, 7) in API detail.
- [04-faq/honest-limits-what-we-dont-claim.md](04-faq/honest-limits-what-we-dont-claim.md) — the limits these bugs revealed.
- [../LEARNINGS.md](../LEARNINGS.md) — the original build notes.
