# M3 Evidence — Symbolication LIVE (SigNoz issue #5494) — Jul 18, 2026

Pipeline exercised end-to-end on the real stack:

1. Symbolicator service running on :4319, upstream `GLASSPANE_UPSTREAM_OTLP=http://localhost:4318`.
2. Real sourcemap uploaded via the CLI:
   `node packages/cli/bin/glasspane.js sourcemap upload --service meridian-web --release 1.4.2 --url http://localhost:4319 apps/demo-webshop/public/dist/shop.min.js.map`
   → `uploaded 1 sourcemap(s) for meridian-web@1.4.2`; `/healthz` → `{"maps":1,"status":"ok"}`.
3. NEW SDK option shipped for the routing: `logsEndpoint` (`data-logs-endpoint`) — log posts go
   to the symbolicator, traces/metrics straight to :4318 (self-traffic exclusion covers both).
   Demo shop: `?otlp=1&sym=1`. Tests still green (60), bundle 9.22 KB gz ≤ 15 KB gate.
4. Real Chrome session (Playwright) clicked "Break the cart" → minified TypeError.

## Result in SigNoz (session abff275e-2cc1-4a1b-9727-c0fed213ecd4), queried via query_range

```
body: Uncaught TypeError: t.map is not a function
stack.symbolicated: True
error.group_id: f5ce2f7870b8e7cf
exception.stacktrace.symbolicated:
TypeError: t.map is not a function
    at renderItems (src/cartlist.js:7:22)
    at breakCart (src/cartlist.js:15:10)
    at HTMLButtonElement.<anonymous> (src/shop.js:42:68)
```

The original minified `exception.stacktrace` (`at o (.../shop.min.js:1:29) ...`) is preserved
alongside — both are queryable ClickHouse attributes, so grouping/alerting on
`error.group_id` and filtering `stack.symbolicated = false` (symbolication gap detection)
work in the plain SigNoz UI.

## Screenshots (SigNoz Logs Explorer, service=meridian-web, severity=ERROR)

- `screenshots/m3-03-minified-log-before.png` — BEFORE: the 02:15 error (captured while logs
  went direct to :4318): only the minified stack, no symbolication attrs.
- `screenshots/m3-02-symbolicated-log-detail.png` — AFTER: the 02:25 error routed through the
  symbolicator: `exception.stacktrace` (minified) + `exception.stacktrace.symbolicated`
  (readable frames) side by side, `stack.symbolicated=true`, `error.group_id` set.
- `screenshots/m3-01-error-logs-list.png` — the filtered error-log list showing both.
