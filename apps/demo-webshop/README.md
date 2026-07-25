# Meridian — GLASSPANE demo webshop

Tiny instrumented shop used for the demo. One command, zero infra:

```bash
npm run demo            # from the repo root (builds SDK + shop, serves :3333)
# or, from this directory: npm start
```

- Default mode: the SDK uses the **console exporter** — open devtools and watch OTLP
  batches print live. No SigNoz needed.
- With SigNoz up: open `http://localhost:3333/?otlp=1` (or `?endpoint=<otlp-base>`).

## Documented faults (the demo's plot)

| Trigger | Fault | What you see |
|---|---|---|
| **Break the cart** | `breakCart()` calls `renderItems(42)` in the minified bundle → `<minified>.map is not a function` (`t.map`, `e.map`, … — whichever name the minifier picked) | ERROR log with the minified stack; after `npm run upload-sourcemaps` (symbolicator on :4319) it re-emits as `renderItems (src/cartlist.js:7)` |
| **Checkout** | `/api/checkout` sleeps 2.5 s | a long `HTTP POST` fetch span; the server logs + echoes the incoming `traceparent`, proving the browser span roots the trace |
| **Mystery button** | no handler, no effect | dead-click spans; hammer it for a rage click |

The shop is built like production: `esbuild --minify --sourcemap`, the `.map` is **never
served** (the server 404s `*.map`) — it is uploaded to the symbolicator instead.
