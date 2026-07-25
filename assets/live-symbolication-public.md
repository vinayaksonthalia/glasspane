# Live symbolication on the public demo — verification

Date: 2026-07-25 · Site: <https://glasspane-rum.vercel.app> · Commits: `91adb0f`, `296b4c6`

**Break the cart** throws a real minified `TypeError`. The drawer now shows the resolved
frame instead of a note explaining that it cannot.

![drawer showing the live symbolicated frame](screenshots/live-symbolication-public-drawer.png)
![375px](screenshots/live-symbolication-public-375.png)

## Headless drive of the PUBLIC page

```
--- PUBLIC glasspane-rum.vercel.app: notes ---
  [gp-tp-note gp-tp-note-live] Symbolicated live — renderItems (src/cartlist.js:7:22) ·
  resolved by the GLASSPANE symbolicator from this build's sourcemap.
--- symbolicate requests: 1 ---
   https://glasspane-rum.vercel.app/api/symbolicate
--- 375px horizontal overflow: 0px ---
--- console errors: 0 total, 0 unexpected ---
  pageerror: e.map is not a function        <- the intended demo fault
RESULT: CLEAN
```

Exactly one symbolicate request: the drawer calls through the `fetch` captured before the
SDK wraps it, so the lookup does not appear as a span in the telemetry it is explaining.

## Public endpoint, curled directly

```
$ curl -X POST https://glasspane-rum.vercel.app/api/symbolicate -H 'Content-Type: application/json' \
    -d '{"service":"meridian-web","release":"1.4.2","type":"TypeError",
         "stack":"TypeError: e.map is not a function\n    at L (…/shop.min.js:1:29)\n    at P (…/shop.min.js:1:222)"}'

{"stack":"TypeError: e.map is not a function\n    at renderItems (src/cartlist.js:7:22)\n    at P (src/cartlist.js:15:10)",
 "resolved":true,"topFrame":"at renderItems (src/cartlist.js:7:22)","group":"f5ce2f7870b8e7cf"}
```

| Case | Result |
|---|---|
| Real demo stack | `resolved:true`, `renderItems (src/cartlist.js:7:22)` |
| Unknown release `9.9.9` | `resolved:false`, stack unchanged (no leak, no error) |
| Body > 256 KB | `413` |
| `GET` | `405` |
| Malformed JSON | `400` |
| Latency, production | 0.34 s / 0.58 s / 0.34 s |

## Frame columns, confirmed against a real browser

`renderItems` minifies to `function L(e){let t=e.map(` — V8 reports column **29** (the `map`
identifier) for `e.map is not a function`. `breakCart` is `function P(){return L(42)}` with
the call at column **222**. The caller frame is load-bearing: the top frame's original name
comes from the mapping name at the call site below it, so dropping frame 2 yields `L`, not
`renderItems`. Chromium produced exactly these columns on the live page.

## Failure path

Verified by killing the symbolicator mid-run: the note reads "the symbolicator did not
answer, so the frame stays minified". The page never displays a frame the service did not
return. In that state the browser also logs one `net::ERR_CONNECTION_REFUSED`, which is the
browser's own network log and not suppressible from JS; the success path is clean.

## Caveat

Rate limiting is a per-instance token bucket (10/min, burst 20). Serverless instances are
ephemeral and parallel, so a client spread across them gets a multiple of that budget and a
cold start resets it. It blunts a runaway page; it is not a defence against a determined
caller.
