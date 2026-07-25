# M5 Evidence — Session Timeline viewer LIVE (Jul 18, 2026)

Rebuilt apps/session-timeline against the project design system: dark-first tokens
(#0A0B0D canvas, hairline borders, Inter + mono), GLASSPANE indigo #5B8DEF accent,
left rail of severity-dotted events (Sentry-breadcrumbs pattern), horizontal
pages/clicks/fetches/errors lanes with a time axis, detail card with attribute grid +
stack panes (symbolicated stack rendered green), skeleton loading + non-blank empty state
listing recent sessions.

Architecture: zero-dep Node server (server.js, :3399) serves the app and PROXIES
/api/v5/query_range so SIGNOZ_API_KEY stays server-side and no CORS is needed.
Queries: traces raw rows (selectFields incl. tag-context attributes — live-verified that
raw rows return ONLY selected fields, so attributes are selected explicitly) + logs raw
rows, both filtered `session.id = '<id>'`, merged and sorted client-side.

Live proof (real sessions from the traffic bot):
- Session 37259c44… (v1.4.3 breaker): 4 events — page load → HTTP GET /api/products →
  Uncaught TypeError (symbolicated ✓, green frames, service.version=1.4.3) → dead click.
  Screenshot: screenshots/m5-01-timeline-session.png
- Session 81900d4a… (shopper): checkout fetch selected; "Open trace … in SigNoz →" deep
  link resolves to http://localhost:8080/trace/0331cbfdb11a42eafcf6d22879f745c3 (the
  stitched browser→backend trace). Screenshot: screenshots/m5-02-timeline-shopper-checkout.png
- Empty state: screenshots/m5-00-timeline-empty-state.png (recent-sessions quick links).

Run: `SIGNOZ_API_KEY=<key> node apps/session-timeline/server.js` → http://localhost:3399.
Honest deviation: vanilla JS single file, not React (documented since P1) — the
design-system layout/tokens are fully applied; the cross-trace session assembly is the point.
