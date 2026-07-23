# GLASSPANE explainer illustrations

Hand-sketched-style explainer images (1600x840 landscape, rendered at 2x) for the blog,
README and docs. One big idea per image. Sources in `src/` (self-contained
HTML + the tiny `sketch.js` wobble engine); re-render with
`python3 src/render.py <html> <png>` (playwright, channel=chrome, dsf=2).

- `01-one-trace-whole-story.png` — browser click (root span) → fetch w/ traceparent → backend API → 2.5s DB query, all under ONE trace_id; red note: "SigNoz's missing frontend, stitched in".
- `02-garbage-in-source-out.png` — minified `e.map is not a function @ t.js:1:9142` → `glasspane sourcemap upload` → readable `renderItems (src/cartlist.js:7:22)`; red note: "SigNoz issue #5494 — answered".
- `03-a-session-assembled.png` — session timeline: page load → browses → rage clicks → JS error (red, symbolicated) → checkout; every dot deep-links to its trace; "the one view SigNoz can't render natively".
- `04-system-architecture.png` — browser page SDK → OTel collector → SigNoz (ClickHouse), with the symbolicator turning minified stacks into readable frames; SigNoz → dashboards & alerts + Session Timeline viewer (query_range); coral traceparent stitch — fetch spans carry it, the browser-rooted trace continues into your instrumented backend.
