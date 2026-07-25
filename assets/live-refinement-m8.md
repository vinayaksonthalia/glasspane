# Live re-verification after the UX refinement pass (M8)

Self-hosted SigNoz **v0.132.2** at `http://localhost:8080`, symbolicator on `:4319`
(upstream `http://localhost:4318`), Meridian on `:3333`, Session Timeline viewer on
`:3399`. Everything below was driven by a real headless Chromium session, not a fixture.

## Setup

```bash
npm install && npm run build
GLASSPANE_STORE_DIR=/tmp/gpstore GLASSPANE_UPSTREAM_OTLP=http://localhost:4318 \
  go run ./services/symbolicator            # :4319
node packages/cli/bin/glasspane.js sourcemap upload \
  --service meridian-web --release 1.4.2 \
  apps/demo-webshop/public/dist/shop.min.js.map
#   ✓ uploaded 1 sourcemap(s) for meridian-web@1.4.2
curl -s localhost:4319/healthz    # {"maps":1,"status":"ok"}
npm run demo                                 # :3333
set -a; source .env; set +a; node apps/session-timeline/server.js   # :3399
```

Then a browser drove: add two products → **Checkout** (2.5 s endpoint) → **Break the
cart** → a 6-click burst on **Track my order**, against
`http://localhost:3333/?otlp=1&sym=1`.

## What SigNoz received — session `530c9448-ec0b-4232-b634-85ad023a9ecb`

Read back through the viewer's `query_range` v5 proxy: **14 events, 1 error, 6.9 s span**.

| Lane | Events |
|---|---|
| pages | `page load · /` |
| clicks | `click · button#checkout`, `rage click · button#dead-button`, `dead click · button#break.danger`, 6× `dead click · button#dead-button` |
| fetches | `HTTP GET /api/products`, `HTTP POST /api/checkout · 2.5s` |
| errors | `Uncaught TypeError: e.map is not a function` |

The error log arrived **already symbolicated** (`stack.symbolicated: true`):

```
exception.stacktrace                 TypeError: e.map is not a function
                                       at L (http://localhost:3333/dist/shop.min.js:1:29)
                                       at P (http://localhost:3333/dist/shop.min.js:1:222)
                                       at HTMLButtonElement.<anonymous> (…shop.min.js:1:8649)
exception.stacktrace.symbolicated    TypeError: e.map is not a function
                                       at renderItems (src/cartlist.js:7:22)
                                       at P (src/cartlist.js:15:10)
                                       at HTMLButtonElement.<anonymous> (src/shop.js:300:133)
error.group_id                       f5ce2f7870b8e7cf
service.name / service.version       meridian-web / 1.4.2
```

`src/cartlist.js:7:22` is the documented fault frame, unchanged by this pass. The
one-letter minified name is whatever esbuild assigned that build (`e` here, `t` in the
earlier evidence) — which is precisely the problem symbolication solves.

![Session Timeline deep-linked to a live session](screenshots/m8-01-session-timeline-deeplink.png)

## Regression checks specific to this pass

| Claim | How it was checked | Result |
|---|---|---|
| A real pointer burst on "Track my order" reaches the button | count clicks landing on `#dead-button` during 4 rapid `mouse.click`s | **4/4** (was 2/4 — the order panel's overlay used to swallow every other click) |
| The rage span still fires | `rage click · button#dead-button` in the live timeline above | present |
| Checkout still stitches | `#checkout[data-stitched]` after a live POST | `true`, `data-took-ms=2501` |
| Cart empties after an order, Checkout disabled when empty | live DOM assertions | pass |
| Product grid failure is recoverable | `/api/products` aborted at the network layer | labelled error + working **Try again** |
| Static Pages export still works | served `docs/` over plain HTTP, headless | 8 products, cart, simulated checkout, break-the-cart, SDK batches, **no 4xx** |
| Deep link | `http://localhost:3399/#<session.id>` | loads the session directly |

## Gates at the time of writing

```
bash scripts/verify.sh   # ALL GREEN — 83 SDK + 9 CLI + 3 viewer tests, Go suite, dashboards, demo boot
npm run size             # 9.89 kB gz (limit 15 kB)
```
