# The static demo's Live telemetry panel — verified against the SDK's own output (M9)

The hosted demo used to say "open DevTools and watch your clicks become telemetry". A
visitor who does not open DevTools saw a fictional storefront and nothing else — the
product's entire output was invisible on the product's own landing page. The fix is an
on-page drawer that streams the SDK's real events.

**The mechanism matters more than the panel.** The SDK's console exporter already prints
every batch it would have POSTed:

```
[glasspane] /v1/traces (3 events)  {resourceSpans: [...]}
```

The static export wraps `console.log` **before** the SDK script tag, keeps the original
behaviour intact, and decodes those very payloads into rows. Nothing is synthesised, and
nothing is re-derived from DOM events — which is why the panel and the console can be
checked against each other, and were. The SDK source is untouched (bundle still
**9.89 KB gz**, gate ≤ 15 KB).

## How it was driven

`docs/` served over plain HTTP (as GitHub Pages does), real headless browsers, no
fixtures. The Chromium runs completed the whole guided loop in order — add a product →
**Checkout** → **Break the cart** → a 5-click burst on **Track my order**. The Firefox
and WebKit runs cover load + step 1, which is what proves the tap and the renderer work
on SpiderMonkey and JSC.

| Engine | Viewport | Result |
|---|---|---|
| Chromium | 1440×900 | 4/4 steps lit, 16 events, 0 console errors |
| Chromium | 375×812 (bottom sheet) | 4/4 steps lit, 16 events, 0 console errors, no horizontal overflow |
| Firefox | 1280×860 | panel auto-opens, 4 batches → 7 rows, step 1 lights (1/4), 0 console errors |
| WebKit | 1280×860 | panel auto-opens, 4 batches → 7 rows, step 1 lights (1/4), 0 console errors |

The only page error in any run is the demo's own deliberate `e.map is not a function`.

## The panel vs. the console — same session, same run

Chromium 1440×900. The console emitted **8** exporter lines; the panel rendered **8**
flush separators and **16** event rows — `2+3+1+1+3+1+1+4 = 16`, matching the counter in
the drawer header and the hero.

| # | Console line | Panel rows for that batch |
|---|---|---|
| 1 | `/v1/traces (2 events)` | `page.load` 109 ms · `HTTP GET /api/products` 65 ms, status 200, traceparent |
| 2 | `/v1/metrics (3 events)` | `browser.sessions.count` · `TTFB` 7.2 ms good · `FCP` 80 ms good |
| 3 | `/v1/traces (1 event)` | `cart.add` (`cart.item Neutrino Mug`) |
| 4 | `/v1/metrics (1 event)` | `LCP` 80 ms good |
| 5 | `/v1/traces (3 events)` | `HTTP POST /api/checkout` 2501 ms · `user.click` on `button#checkout` (`requests 1`) · `checkout.complete` (`order.id MR-104595`) |
| 6 | `/v1/logs (1 event)` | `ERROR TypeError: e.map is not a function` + minified-frame note |
| 7 | `/v1/metrics (1 event)` | `browser.errors.count` |
| 8 | `/v1/traces (4 events)` | `order.track_open` · `user.interaction` `rage_click` on `button#dead-button` · two `dead_click` spans from the tail of the burst |

Row 5 is the stitching story readable without a backend: the click span and the fetch
span share one trace id, and the fetch row shows the `traceparent` the SDK put on the
wire. Row 6 is deliberately honest — the static page has no symbolicator, so the row says
so and names where the frame resolves (`renderItems`, `src/cartlist.js:7:22`) instead of
pretending.

## Honest limits, stated on the page

- The error row is **minified**. Symbolication needs the symbolicator service and an
  uploaded sourcemap; neither exists on a static host. The row says this in place.
- Checkout is the pre-existing **simulated** 2.5 s call (no backend on Pages). The
  telemetry around it is genuine; the note in the demo card and the family bar still say
  the flow is simulated.
- `flushIntervalMs: 900` is a static-export delta (default 5000) so rows arrive while a
  visitor is still looking. It is a real SDK batch, flushed sooner — the drawer labels
  every batch boundary rather than hiding it.
- One dead-click caveat, inherent to any on-page panel: the SDK calls a click "dead" when
  nothing in the DOM changed within 600 ms, and a batch landing in that window is a DOM
  change. A dead click immediately after other telemetry can therefore go unreported
  while the drawer is open. Clicks in a quiet window still report: both runs above
  recorded real `dead_click` spans with the drawer open and streaming.

## Screenshots

| Shot | Content |
|---|---|
| screenshots/m9-03-live-telemetry-first-load.png | First load, 1440×900: hero counter, drawer auto-opened on the first batch, `page.load` + `HTTP GET` + vitals already streaming |
| screenshots/m9-01-live-telemetry-desktop.png | After the full loop: 4/4 steps, error row with the minified-frame note, rage-click span |
| screenshots/m9-02-live-telemetry-mobile-375.png | 375 px bottom sheet after the same loop, real order placed behind it |
