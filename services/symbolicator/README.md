# GLASSPANE Symbolicator

Sourcemap symbolication service for GLASSPANE, a browser RUM toolkit for
SigNoz. This is the answer to [SigNoz issue #5494](https://github.com/SigNoz/signoz/issues/5494):
minified JavaScript stack traces arriving as OTel logs are resolved back to
original source files, lines, and function names, so **symbolicated stacks
become queryable telemetry**.

The browser SDK emits JS errors as OTLP/HTTP JSON logs with attributes
`exception.type`, `exception.message`, `exception.stacktrace` (the raw JS
stack string) and resource attributes `service.name` / `service.version`.
This service sits in front of the OTLP collector: you upload sourcemaps per
service+release, it rewrites matching log records, and re-emits them upstream.

## Run

```sh
go run .
```

| Env var | Default | Meaning |
|---|---|---|
| `GLASSPANE_SYMBOLICATOR_PORT` | `4319` | HTTP listen port |
| `GLASSPANE_STORE_DIR` | `./store` | Sourcemap storage directory (resolved to an absolute path and logged at startup) |
| `GLASSPANE_UPSTREAM_OTLP` | `http://localhost:4318` | OTLP base URL to re-emit to (`POST <upstream>/v1/logs`). Set to `-` to print payloads to stdout instead (offline mode). |
| `GLASSPANE_UPLOAD_TOKEN` | *(unset)* | If set, `POST /api/sourcemaps/upload` requires `Authorization: Bearer <token>`. Unset = open uploads (demo mode). |
| `GLASSPANE_CORS_ORIGINS` | `*` | Comma-separated allowed origins. A trailing `:*` wildcards the port (`http://localhost:*`). Origins outside the list get no `Access-Control-Allow-Origin` header at all. |
| `GLASSPANE_RATE_LIMIT_PER_MIN` | `0` (off) | Sustained requests/minute per client for `POST /api/symbolicate`. Other routes are never limited. |
| `GLASSPANE_RATE_LIMIT_BURST` | `2 ×` the per-minute rate | Bucket size, i.e. how many requests may arrive at once. |
| `GLASSPANE_TRUST_PROXY` | *(unset)* | `1` identifies clients by `X-Forwarded-For` instead of the socket address. Required for per-visitor limiting behind a proxy — and spoofable, see below. |

Sourcemaps are persisted at `store/<service>/<release>/<file>.map` and
re-indexed at startup, so restarts keep maps. **The default store dir is
relative to the working directory** — start the service from a different
directory and it will (correctly but confusingly) see zero maps; the startup
log prints the absolute store path and WARNs when the store is empty
("errors will pass through unsymbolicated"). Set `GLASSPANE_STORE_DIR` to pin
it. All endpoints answer CORS (including `OPTIONS` preflight) so a browser can
post directly in demos; by default that is the wildcard `*`, which
`GLASSPANE_CORS_ORIGINS` narrows.

## Trust model (read before deploying anywhere real)

This service is designed to run **inside your perimeter, in front of nothing**:

- The upload endpoint is unauthenticated by default and accepts up to 64 MB
  multipart posts — set `GLASSPANE_UPLOAD_TOKEN` (and have CI send
  `Authorization: Bearer …`, supported by the `glasspane` CLI via standard
  fetch headers) or gate it behind your ingress before exposing it.
- CORS defaults to wildcard (`*`) on every route so demo pages can post logs
  directly. That is a demo affordance, not a production posture — set
  `GLASSPANE_CORS_ORIGINS` to the origins you actually serve.
- `/v1/logs` accepts telemetry from anyone who can reach it, exactly like a
  bare OTLP collector port — apply the same network placement you give your
  collector. It is deliberately **not** rate limited: dropping telemetry to
  shed load defeats the purpose of collecting it.
- Rate limiting is off by default and, when enabled, covers `/api/symbolicate`
  only. It is an in-process token bucket: a restart forgives everyone, and each
  replica keeps its own buckets. It blunts a hot loop, not a distributed flood.
- Behind a proxy every request arrives from the proxy's address, so per-client
  limiting needs `GLASSPANE_TRUST_PROXY=1` — which trusts a header the client
  sets. A determined caller can rotate `X-Forwarded-For` and sidestep the
  limit. Treat the limiter as a courtesy, never as a security control.
- Sourcemaps parse into process memory (no eviction).

## API

### `GET /healthz`

`200` — `{"status":"ok","maps":<number of indexed sourcemaps>}`

### `POST /api/sourcemaps/upload`

Multipart form:

- field `service` — e.g. `meridian-web` (must match resource `service.name`)
- field `release` — e.g. `1.4.2` (must match resource `service.version`)
- one or more file parts named `sourcemap`, filename = the original map
  filename, e.g. `bundle.min.js.map`

```sh
curl -F service=meridian-web -F release=1.4.2 \
     -F sourcemap=@dist/bundle.min.js.map \
     http://localhost:4319/api/sourcemaps/upload
```

`200` — `{"stored":N}`. `400` with `{"error":...}` on missing fields, invalid
names (path separators, `..`), or an unparsable sourcemap.

The lookup key strips the trailing `.map`: uploading `bundle.min.js.map`
serves stack frames whose script URL basename is `bundle.min.js` (query
strings and fragments on the URL are ignored).

### `POST /api/symbolicate`

Symbolicates one stack and **returns the result to the caller** instead of
forwarding it upstream — the difference that lets a page show a resolved frame
in its own UI.

```sh
curl -X POST http://localhost:4319/api/symbolicate \
     -H 'Content-Type: application/json' \
     -d '{"service":"meridian-web","release":"1.4.2","type":"TypeError",
          "stack":"TypeError: e.map is not a function\n    at L (/shop.min.js:1:29)\n    at P (/shop.min.js:1:222)"}'
```

```json
{
  "stack": "TypeError: e.map is not a function\n    at renderItems (src/cartlist.js:7:22)\n    at P (src/cartlist.js:15:10)",
  "resolved": true,
  "topFrame": "at renderItems (src/cartlist.js:7:22)",
  "group": "f5ce2f7870b8e7cf"
}
```

Only `stack` is required. `service`/`release` select the sourcemap; `type` only
feeds the `group` fingerprint. Resolution is identical to `/v1/logs` — same
parser, same caller-frame naming.

The endpoint is **read-only**: it resolves against maps already in the store and
writes nothing. An unknown `service`/`release` is not an error — the stack comes
back unchanged with `"resolved": false`.

`400` on malformed JSON or a missing stack, `413` above 256 KB, `429` when rate
limited (with `Retry-After`).

> The response carries source paths and identifiers read out of a sourcemap.
> Escape it on render. The shipped drawer builds every node with `textContent`.

### `POST /v1/logs`

Accepts a standard OTLP/HTTP JSON `ExportLogsServiceRequest`. For every log
record that has an `exception.stacktrace` attribute and does **not** already
have `stack.symbolicated`:

1. The JS stack is parsed. Supported frame formats:
   - Chrome/V8: `    at func (http://host/path/bundle.min.js:1:2345)`
   - Chrome/V8 anonymous: `    at http://host/path/bundle.min.js:1:2345`
   - Firefox/Safari: `func@http://host/path/bundle.min.js:1:2345`
   Non-frame lines (the `TypeError: ...` header, node internals) pass through
   verbatim.
2. Each frame is looked up by `(service.name, service.version, URL basename)`
   and resolved through the stored sourcemap. A frame's original function
   name is taken from the sourcemap `name` at its **caller's** position (the
   callee identifier at the call site — the same trick Sentry uses), falling
   back to the name in the raw stack.
3. Attributes set on the record:
   - `exception.stacktrace.symbolicated` (string) — same line order, frames
     rendered as `    at renderItems (src/cartlist.ts:42:22)`; unresolved
     frames keep their original text. Set even on a total miss (passthrough,
     spec FR-6).
   - `stack.symbolicated` (bool) — `true` if at least one frame resolved,
     `false` otherwise (unknown release, no maps, unparsable stack).
   - `error.group_id` (string) — first 16 hex chars of
     `sha256(exception.type + "|" + top frame)`, where the top frame is the
     first symbolicated frame, or the first raw frame if it did not resolve.

The original `exception.stacktrace` is never modified. The (modified) payload
is then re-emitted to `<upstream>/v1/logs`. **Upstream failure never loses
data and never fails the client**: the error and the full payload are logged,
and the client still gets `200 {"partialSuccess":{}}`.

Column conventions: JS stacks are 1-based columns; `go-sourcemap` mappings use
0-based generated/original columns, so the service passes `col-1` in and adds
1 back on the way out. This is pinned by the golden test.

## Test fixtures

`go test ./...` is fully offline; the fixtures under `testdata/` are
committed. They were generated once like this:

1. `testdata/src/cartlist.ts` / `testdata/src/app.ts` — hand-written. `app.ts`
   deliberately calls `renderItems(null)` so `items.map` throws.
2. Bundle (network needed only for this step, via npx):
   ```sh
   npx -y esbuild testdata/src/app.ts --bundle --minify --sourcemap \
       --outfile=testdata/dist/bundle.min.js
   ```
3. `node testdata/dist/bundle.min.js` throws a real
   `TypeError: Cannot read properties of null (reading 'map')`; its actual
   `error.stack` (real line:col offsets into the minified bundle) was saved to
   `testdata/minified_stack.txt` with the local file path rewritten to
   `http://localhost:3333/bundle.min.js`.
4. Expected original positions were read back through the sourcemap and are
   hard-coded in `symbolicate_test.go`. The golden top frame is
   `at renderItems (src/cartlist.ts:42:22)` — the `items.map` call site inside
   `renderItems`.

If you edit the fixture sources you must redo steps 2–4 and update the golden
constants (`goldenStack`, `goldenTopFrame`).

## Files

- `main.go` — env wiring, HTTP handlers, CORS, upstream forwarding
- `store.go` — sourcemap upload, on-disk layout, mutex-protected index
- `stackparse.go` — Chrome/Firefox stack-frame parsing
- `symbolicate.go` — frame resolution, caller-name lookup, fingerprinting
- `otlp.go` — hand-rolled OTLP/HTTP JSON model (no OTel proto deps) +
  attribute helpers

## Status (honest)

Works and is fully tested for the flows above. Known limitations:

- Only Chrome/V8 and Firefox/Safari stack formats; eval frames, `async`
  prefixes, and wasm frames pass through unparsed (which is safe — they are
  preserved verbatim).
- Frame ↔ map matching is by URL **basename** only; two different scripts with
  the same basename in one release would collide.
- Sourcemaps are parsed into memory at upload/startup; very large maps for
  many releases will grow the process. No eviction or retention policy yet.
- `/v1/logs` forwards synchronously with a 10s timeout; there is no retry
  queue — a failed export is logged (with the payload) but not replayed.
- Upload auth is opt-in (`GLASSPANE_UPLOAD_TOKEN`); leave it unset only inside
  a trusted perimeter (see Trust model above).
- OTLP protobuf (`content-type: application/x-protobuf`) is not accepted —
  JSON only, matching the browser SDK.
