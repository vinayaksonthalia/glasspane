# GLASSPANE assets — live-verification evidence index (Jul 18, 2026 deepening wave)

> **Brand assets** (logo, icon, PNG renders + usage): [`brand/`](brand/README.md).

Everything here was produced against the REAL stack: real Chrome (Playwright) sessions on
the Meridian shop → OTLP → live SigNoz v0.132.2 → queried back via /api/v5/query_range +
ClickHouse. Nothing is mocked.

## Evidence documents

| File | What it proves |
|---|---|
| live-e2e-m2-stitched-trace.md | THE category proof: one trace `user.click`(root) → fetch → `meridian-api` → 2.5s work; vitals + error logs live; environment fixes (CORS, broken histogramQuantile UDF found+fixed) |
| live-symbolication-m3.md | #5494 live: CLI sourcemap upload → browser TypeError re-emitted `stack.symbolicated=true`, readable frames, error.group_id |
| live-dashboards-alerts-m4.md | 3 dashboards + 3 rules imported via APIs, schema drift found+fixed, panels on real 10-session traffic; privacy prober → 0 leaks |
| live-session-timeline-m5.md | Timeline viewer driven by real sessions; deep links into the stitched trace |
| live-rage-spa-panels-m6.md | Rage/dead clicks live, SPA route templating, broken-stitch NOT-IN panel (2 real breaks), flag-combo panel, symbolication-gaps NOT EXISTS panel |
| live-funnel-argus-e1-e6.md | Trace funnel on RUM spans (50% conversion, real drop-offs) + the cross-project moment |
| e6-argus-rca-of-glasspane-incident-inv-0d3daf4f0f.md | ARGUS's actual RCA of the GLASSPANE frontend incident (CONFIRMED .map()-on-non-array, exemplar browser traces cited) |
| live-telemetry-panel-m9.md | The hosted demo stops needing DevTools: the static export's Live telemetry drawer renders the SDK's own console-exporter batches — panel rows matched line-for-line against the console, on chromium+firefox+webkit and at 375px |
| live-crossbrowser-verification.md (+ live-crossbrowser-run.json) | Chrome-only limit CLOSED: real Playwright grid (chromium+firefox+webkit) — every core feature works on all three and lands in SigNoz; symbolication across V8/SpiderMonkey/JSC stack formats; CLS+long-task documented Chromium-only; full feature×browser matrix + exact queries + raw run JSON |

## Screenshots (screenshots/, retina @2x, 30 files)

Purity note (fix-crew, Jul 18): m2-02, m4-04, m5-00/01/02, m6-03-funnel-list, m7-01
were recaptured after the product audit — services/alerts filtered to
GLASSPANE-only artifacts, a personal email redacted from the funnel list, and the
viewer shots refreshed after its XSS/severity-color fixes. e6-01/02 deliberately show
ARGUS artifacts — the cross-project presence there IS the point.

| Shot | Content |
|---|---|
| m2-01-stitched-trace-click-to-backend.png | THE MONEY SHOT — SigNoz waterfall: user.click root → HTTP POST → POST /api/checkout → checkout.process (2 services, 1 trace) |
| m2-02-services-meridian.png | Services list, Application filter = "meridian" (meridian-web + meridian-api only) |
| m2-03-traces-explorer-meridian-session.png | Traces explorer over a meridian session |
| m3-00-logs-explorer-raw.png | Logs explorer, raw view (context for the error-log shots) |
| m3-01/02/03 | Error-log list; AFTER (symbolicated attrs side-by-side); BEFORE (minified only) |
| m4-01/02/03 | Web Vitals (p75s vs Google thresholds), Errors (groups table), Sessions dashboards |
| m4-04-alert-rules.png | Alert rules page filtered to "GLASSPANE" — the 3 shipped rules, nothing else |
| m5-00/01/02 | Timeline viewer: empty state (with live recent-session links), error session (symbolicated stack, green earned by `stack.symbolicated=true`), shopper session w/ trace deep link |
| m6-01-errors-flags-and-symbolication-gaps.png / m6-02-sessions-rage-heatmap-broken-stitch.png | Flag-combo + symbolication-gaps panels; rage-heatmap + broken-stitch panels |
| m6-01-dashboard-errors-extended.png / m6-02-dashboard-sessions-extended.png | Full extended Errors / Sessions dashboards (superset views of the above) |
| m6-03-trace-funnel-frontend.png | Funnels UI: 8→5→4, conversion 50%, slowest traces |
| m6-03-funnel-list.png | Funnels list (creator chip redacted) |
| m7-01-meridian-store.png | The Meridian storefront after the premium visual pass (desktop) |
| m7-02-meridian-store-mobile.png | The storefront at 390px — responsive layout, cart badge |
| m8-01/02/03 | Session-timeline deep link; the storefront and its mobile layout after the refinement pass |
| m9-03-live-telemetry-first-load.png | Static demo on first load — hero counter + the drawer auto-opened by the first batch |
| m9-01-live-telemetry-desktop.png | Static demo after the four-step loop: 4/4 lit, error row with the minified-frame note, rage-click span |
| m9-02-live-telemetry-mobile-375.png | The same drawer as a bottom sheet at 375px |
| e6-01/02 | ARGUS auto-created evidence dashboard for the frontend incident; the browser trace ARGUS cited |

- illustrations/ — three hand-sketched explainer illustrations (one trace whole story, garbage in source out, a session assembled); see illustrations/README.md
