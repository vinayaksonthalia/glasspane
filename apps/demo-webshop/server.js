// Meridian demo server — zero dependencies. Serves the shop, the SDK bundle, and two
// API endpoints (one deliberately slow). OTel-instrumented by hand (same thin-OTLP
// philosophy as the SDK): every /api request continues the incoming W3C `traceparent`
// as a SERVER span (service.name=meridian-api) with an internal child span for the real
// work — so the browser click span ROOTS a trace that runs finger → fetch → backend → work.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const SDK = join(ROOT, "../../packages/browser/dist/glasspane.iife.js");
const PORT = Number(process.env.PORT || 3333);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};

const PRODUCTS = [
  { id: 1, name: "Neutrino Mug", price: 14, tag: "Kitchen", blurb: "Hand-glazed stoneware, 350 ml. Keeps coffee warm past the second sip.", rating: 4.8, reviews: 214 },
  { id: 2, name: "Tachyon Tee", price: 25, salePrice: 19, tag: "Apparel", blurb: "Heavyweight organic cotton, garment-dyed. Softer every wash.", rating: 4.6, reviews: 178 },
  { id: 3, name: "Quark Socks", price: 9, tag: "Apparel", blurb: "Merino blend, cushioned sole. The pair that never goes missing.", rating: 4.9, reviews: 402 },
  { id: 4, name: "Muon Cap", price: 18, tag: "Apparel", blurb: "Brushed wool five-panel with an unstructured crown.", rating: 4.5, reviews: 96 },
  { id: 5, name: "Photon Candle", price: 22, salePrice: 17, tag: "Home", blurb: "Cedar & fig, 50-hour burn. Poured by hand in small batches.", rating: 4.7, reviews: 151 },
  { id: 6, name: "Gluon Carafe", price: 32, tag: "Kitchen", blurb: "One-litre borosilicate carafe with a walnut stopper.", rating: 4.8, reviews: 87, isNew: true },
  { id: 7, name: "Boson Notebook", price: 12, tag: "Studio", blurb: "Dot-grid, lay-flat binding, 120 gsm paper that takes ink kindly.", rating: 4.6, reviews: 233, isNew: true },
  { id: 8, name: "Hadron Tote", price: 28, tag: "Studio", blurb: "18 oz waxed canvas, interior sleeve, rivet-reinforced straps.", rating: 4.7, reviews: 119, isNew: true },
];

function json(res, status, body, extra = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...extra });
  res.end(JSON.stringify(body));
}

// ---- minimal server-side OTel (hand-rolled OTLP/HTTP JSON, zero deps) ----------------
const OTLP = process.env.MERIDIAN_OTLP || "http://localhost:4318";
const RELEASE = process.env.MERIDIAN_RELEASE || "1.4.2";
const hex = (n) => randomBytes(n).toString("hex");
const nanos = (ms) => String(Math.round(ms)) + "000000";

/** Parse an incoming W3C traceparent → {traceId, spanId} or null. */
function parseTraceparent(tp) {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(tp || "");
  return m ? { traceId: m[1], spanId: m[2] } : null;
}

const spanQueue = [];
let flushTimer = null;
function exportSpan(span) {
  spanQueue.push(span);
  if (!flushTimer) flushTimer = setTimeout(flushSpans, 1000);
}
async function flushSpans() {
  flushTimer = null;
  const spans = spanQueue.splice(0);
  if (!spans.length) return;
  const body = {
    resourceSpans: [{
      resource: { attributes: [
        { key: "service.name", value: { stringValue: "meridian-api" } },
        { key: "service.version", value: { stringValue: RELEASE } },
        { key: "telemetry.sdk.name", value: { stringValue: "glasspane-demo-node" } },
      ] },
      scopeSpans: [{ scope: { name: "meridian-api", version: RELEASE }, spans }],
    }],
  };
  try {
    await fetch(`${OTLP}/v1/traces`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    /* SigNoz not running — demo still works, spans just aren't exported */
  }
}

/** Wrap an API handler in a SERVER span continuing the browser's trace context. */
function mkSpan(name, kind, traceId, parentSpanId, startMs, attrs = {}) {
  return {
    traceId, spanId: hex(8), parentSpanId: parentSpanId || undefined,
    name, kind,
    startTimeUnixNano: nanos(startMs), endTimeUnixNano: nanos(startMs), // end patched on finish
    attributes: Object.entries(attrs).map(([k, v]) => ({
      key: k,
      value: typeof v === "number" ? { intValue: String(v) } : typeof v === "boolean" ? { boolValue: v } : { stringValue: String(v) },
    })),
    status: { code: 0 },
  };
}
function finishSpan(span, status = 0, message) {
  span.endTimeUnixNano = nanos(Date.now());
  span.status = { code: status, message };
  exportSpan(span);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const tp = req.headers["traceparent"] || null;
  if (tp) console.log(`[meridian] ${req.method} ${url.pathname} traceparent=${tp}`);

  if (url.pathname === "/api/products") {
    const ctx = parseTraceparent(tp);
    const t0 = Date.now();
    const server = mkSpan("GET /api/products", 2, ctx?.traceId || hex(16), ctx?.spanId, t0, {
      "http.request.method": "GET", "http.route": "/api/products", "url.path": "/api/products",
    });
    const work = mkSpan("products.lookup", 1, server.traceId, server.spanId, t0, { "products.count": PRODUCTS.length });
    finishSpan(work);
    const out = json(res, 200, PRODUCTS, tp ? { traceparent: tp } : {});
    server.attributes.push({ key: "http.response.status_code", value: { intValue: "200" } });
    finishSpan(server);
    return out;
  }
  if (url.pathname === "/api/checkout") {
    // DOCUMENTED FAULT #2: the slow endpoint (~2.5 s) — shows up as a long fetch span
    // AND, stitched, as a slow `checkout.process` span inside the browser-rooted trace.
    const ctx = parseTraceparent(tp);
    const t0 = Date.now();
    const server = mkSpan("POST /api/checkout", 2, ctx?.traceId || hex(16), ctx?.spanId, t0, {
      "http.request.method": "POST", "http.route": "/api/checkout", "url.path": "/api/checkout",
    });
    const work = mkSpan("checkout.process", 1, server.traceId, server.spanId, Date.now(), {
      "checkout.step": "inventory+payment (deliberately slow)",
    });
    await new Promise((r) => setTimeout(r, 2500));
    finishSpan(work);
    server.attributes.push({ key: "http.response.status_code", value: { intValue: "200" } });
    finishSpan(server);
    return json(res, 200, { ok: true, tookMs: Date.now() - t0, traceparentSeen: Boolean(tp) });
  }

  // static files
  let path = url.pathname === "/" ? "/index.html" : url.pathname;
  if (path === "/glasspane.iife.js") {
    try {
      const buf = await readFile(SDK);
      res.writeHead(200, { "Content-Type": MIME[".js"] });
      return res.end(buf);
    } catch {
      return json(res, 500, { error: "SDK not built — run: npm run build -w @glasspane/browser" });
    }
  }
  // never serve sourcemaps in "production" — they go to the symbolicator only
  if (path.endsWith(".map")) return json(res, 404, { error: "sourcemaps are not shipped to browsers" });

  const file = normalize(join(ROOT, "public", path));
  if (!file.startsWith(join(ROOT, "public"))) return json(res, 403, { error: "forbidden" });
  try {
    const buf = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
    res.end(buf);
  } catch {
    json(res, 404, { error: "not found" });
  }
});

server.listen(PORT, () => {
  console.log(`
  Meridian demo webshop → http://localhost:${PORT}
    default: SDK console exporter (zero infra — open devtools)
    with SigNoz: http://localhost:${PORT}/?otlp=1   (OTLP → http://localhost:4318)
    faults: "Break the cart" (JS TypeError) · "Checkout" (slow 2.5s endpoint)
`);
});
