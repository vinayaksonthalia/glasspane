# E1 + E6 Evidence — Trace funnel on RUM data & the cross-project moment (Jul 18, 2026)

## E1 — Trace funnel on frontend spans (SigNoz funnels feature on RUM data)

Funnel `Meridian checkout — click to backend` (id 019f71f8-f21f-77c7-91ce-7838240eaab8),
created via POST /api/v1/trace-funnels/new + PUT /trace-funnels/steps/update:
step1 meridian-web `user.click` → step2 meridian-web `HTTP POST` → step3 meridian-api
`POST /api/checkout` (funnels correlate steps within a trace — exactly what GLASSPANE's
click-rooted stitched traces provide; a cross-page funnel is roadmap, documented honestly).

LIVE numbers in the funnel UI (last 30m of traffic-bot sessions): **8 clicks → 5 fetches
(−37%) → 4 backend checkouts (−20%), overall conversion 50.00%, step1→2 conversion
62.50%**, slowest-5-traces table with clickable trace ids, avg duration 2.5ms / p99 3ms.
Screenshot: screenshots/m6-03-trace-funnel-frontend.png (+ funnel list m6-03-funnel-list.png).
API note: /analytics/overview REST endpoint returns a NaN-marshal error on v0.132.2
(playbook §6 fragility confirmed); the UI's step-analytics calls work — documented.

## E6 — THE CROSS-PROJECT MOMENT: GLASSPANE alert → ARGUS investigates the frontend

Full loop, zero human input:
1. Real browser error storm (Playwright, 20 × "Break the cart", release 1.4.3, session
   2d00c4fa-97fe-46de-86c1-2cdce390f7ab).
2. Rule `GLASSPANE: browser error spike` (browser.errors.count > 10/5m, grouped by
   service.name) FIRED (value 20) → webhook channel argus-webhook → ARGUS :7331
   (ARGUS_LLM_PROVIDER=claude-cli; argus/ untouched, run per its TRY-IT-YOURSELF.md).
3. **ARGUS investigation inv-0d3daf4f0f — hypothesis CONFIRMED at 55%**:
   "A frontend deploy introduced a code path that calls .map() on a non-array API
   response, causing uncaught TypeErrors in the browser" — verified by querying the
   GLASSPANE error logs ("found 'map is not a function' in 40 matching rows"), citing
   exemplar BROWSER traces (culprit spans in meridian-web, deep links into SigNoz),
   both error-group log signatures (t.map/e.map + the flag bug), impact numbers
   (error rate 0→1.6%, throughput 4.7x), and auto-creating evidence dashboard
   019f7201-9c5f-7a69-93e9-7c47d8501230. Honestly flagged for human review (55% < 75%).

ARGUS autonomously investigating GLASSPANE's telemetry — the ecosystem story.

Evidence: assets/e6-argus-rca-of-glasspane-incident-inv-0d3daf4f0f.md (full RCA),
screenshots/e6-01-argus-evidence-dashboard-frontend-incident.png,
screenshots/e6-02-argus-cited-browser-trace.png.

Earlier honest iteration kept: the first storm's alert carried no service label →
ARGUS DEGRADED honestly (inv-ebc62d8028); fix = groupBy service.name on the rule —
that iteration story is blog material (the alert-contract matters).
