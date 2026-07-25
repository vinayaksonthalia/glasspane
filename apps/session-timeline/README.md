# Session Timeline viewer (P1)

The one UI SigNoz can't render natively: a whole user session assembled **across traces**.
Enter a `session.id` (from any GLASSPANE span/log attribute, or `Glasspane.sessionId`);
the viewer queries SigNoz `POST /api/v5/query_range` (traces signal,
`filter.expression: "session.id = '<id>'"`) and lays pages, clicks, fetches and errors
on four horizontal lanes (Web Vitals are metrics — they live on the dashboards, not here). Every event with a `trace_id` deep-links into the SigNoz
trace view.

## Run

```bash
set -a; source ../../.env; set +a         # SIGNOZ_API_KEY (repo root)
node server.js                             # → http://localhost:3399
```

`server.js` (zero deps) serves the app and proxies `/api/v5/query_range` so the API key
stays server-side and no CORS is needed. Paste a `session.id` — or click one of the
recent-session links in the empty state.

## Honest status

LIVE-verified (Jul 18) against real sessions: raw traces rows return only selected
fields, so the query selects tag-context attributes explicitly; logs merged in; the error
card renders the symbolicated stack (green) and every fetch deep-links to
`/trace/<trace_id>` in SigNoz. Design follows this project's internal design system (dark-first, indigo,
severity-dotted rail — Sentry-breadcrumbs pattern). Vanilla JS single file, not React
(deliberate: zero build, the cross-trace assembly is the point). Session-scoped Web
Vitals are intentionally absent — vitals are histograms and session ids never go on
metric labels (NFR-4).
