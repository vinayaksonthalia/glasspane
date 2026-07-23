// GLASSPANE Session Timeline — tiny zero-dependency server.
// Serves the viewer AND proxies SigNoz query_range so the SIGNOZ_API_KEY stays
// server-side (never shipped to the browser) and no CORS config is needed.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT || 3399);
const SIGNOZ = (process.env.SIGNOZ_URL || "http://localhost:8080").replace(/\/+$/, "");
const KEY = process.env.SIGNOZ_API_KEY || "";

const server = createServer(async (req, res) => {
  if (req.url === "/signoz/query_range" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      try {
        const upstream = await fetch(`${SIGNOZ}/api/v5/query_range`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "SIGNOZ-API-KEY": KEY },
          body,
        });
        const text = await upstream.text();
        res.writeHead(upstream.status, { "Content-Type": "application/json" });
        res.end(text);
      } catch (e) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
    return;
  }
  if (req.url === "/config") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ signozUrl: SIGNOZ, hasKey: Boolean(KEY) }));
  }
  try {
    const buf = await readFile(join(ROOT, "index.html"));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});

server.listen(PORT, () => {
  console.log(`
  GLASSPANE Session Timeline → http://localhost:${PORT}
    SigNoz: ${SIGNOZ} (API key ${KEY ? "loaded from env" : "MISSING — set SIGNOZ_API_KEY"})
`);
});
