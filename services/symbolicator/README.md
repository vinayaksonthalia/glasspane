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

Sourcemaps are persisted at `store/<service>/<release>/<file>.map` and
re-indexed at startup, so restarts keep maps. **The default store dir is
relative to the working directory** — start the service from a different
directory and it will (correctly but confusingly) see zero maps; the startup
log prints the absolute store path and WARNs when the store is empty
("errors will pass through unsymbolicated"). Set `GLASSPANE_STORE_DIR` to pin
it. All endpoints answer permissive CORS (including `OPTIONS` preflight), so a
browser can post directly in demos.

## Trust model (read before deploying anywhere real)

This service is designed to run **inside your perimeter, in front of nothing**:

- The upload endpoint is unauthenticated by default and accepts up to 64 MB
  multipart posts — set `GLASSPANE_UPLOAD_TOKEN` (and have CI send
  `Authorization: Bearer …`, supported by the `glasspane` CLI via standard
  fetch headers) or gate it behind your ingress before exposing it.
- CORS is wildcard (`*`) on every route so demo pages can post logs directly.
  That is a demo affordance, not a production posture.
- `/v1/logs` accepts telemetry from anyone who can reach it, exactly like a
  bare OTLP collector port — apply the same network placement you give your
  collector.
- There is no rate limiting; sourcemaps parse into process memory (no
  eviction).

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
