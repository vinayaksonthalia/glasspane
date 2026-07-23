import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initSnippet, main, parseArgs, uploadSourcemaps } from "../src/cli.js";

describe("parseArgs", () => {
  it("splits flags and positionals", () => {
    expect(parseArgs(["--service", "web", "--release", "1.0", "a.map", "b.map"])).toEqual({
      flags: { service: "web", release: "1.0" },
      positional: ["a.map", "b.map"],
    });
  });
});

describe("initSnippet", () => {
  it("renders a script tag with data attrs", () => {
    const s = initSnippet({ endpoint: "http://x:4318", app: "shop", release: "2.0" });
    expect(s).toContain('data-endpoint="http://x:4318"');
    expect(s).toContain('data-app="shop"');
    expect(s).toContain('data-release="2.0"');
  });

  it("emits a working relative src (not the unpublished unpkg URL) until npm publish", () => {
    const s = initSnippet({});
    expect(s).toContain('src="/glasspane.iife.js"');
    // the future CDN path lives only in the honesty comment, never as the live src
    expect(s).not.toMatch(/src="https:\/\/unpkg/);
    expect(s).toContain("not on npm yet");
  });

  it("honors --src override", () => {
    expect(initSnippet({ src: "/static/gp.js" })).toContain('src="/static/gp.js"');
  });
});

describe("sourcemap upload", () => {
  let server;
  let port;
  let received;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        received = {
          url: req.url,
          method: req.method,
          contentType: req.headers["content-type"],
          body: Buffer.concat(chunks).toString("latin1"),
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ stored: 1 }));
      });
    });
    await new Promise((r) => server.listen(0, r));
    port = server.address().port;
  });

  afterAll(() => server.close());

  it("posts multipart with service/release fields and named map files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gp-cli-"));
    const mapPath = join(dir, "bundle.min.js.map");
    await writeFile(mapPath, JSON.stringify({ version: 3, sources: ["src/CartList.tsx"], mappings: "" }));

    const res = await uploadSourcemaps({
      service: "meridian-web",
      release: "1.4.2",
      url: `http://127.0.0.1:${port}`,
      files: [mapPath],
    });
    expect(res).toEqual({ stored: 1 });
    expect(received.url).toBe("/api/sourcemaps/upload");
    expect(received.method).toBe("POST");
    expect(received.contentType).toMatch(/^multipart\/form-data/);
    expect(received.body).toContain('name="service"');
    expect(received.body).toContain("meridian-web");
    expect(received.body).toContain('name="release"');
    expect(received.body).toContain("1.4.2");
    expect(received.body).toContain('filename="bundle.min.js.map"');
    expect(received.body).toContain("src/CartList.tsx");
  });

  it("errors without required flags", async () => {
    await expect(uploadSourcemaps({ url: "http://x", files: ["a"] })).rejects.toThrow(/--service/);
  });

  it("maps ENOENT to a human 'sourcemap file not found' message", async () => {
    await expect(
      uploadSourcemaps({ service: "s", release: "r", url: "http://x", files: ["/no/such/file.map"] }),
    ).rejects.toThrow(/sourcemap file not found: \/no\/such\/file\.map/);
  });

  it("names the upload URL and keeps the cause chain when the symbolicator is down", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gp-cli-"));
    const mapPath = join(dir, "a.map");
    await writeFile(mapPath, "{}");
    // simulate Node fetch's real failure shape: "fetch failed" with an AggregateError cause
    const agg = new AggregateError([new Error("connect ECONNREFUSED 127.0.0.1:59999")], "");
    const failingFetch = () => Promise.reject(Object.assign(new Error("fetch failed"), { cause: agg }));
    let err;
    try {
      await uploadSourcemaps(
        { service: "s", release: "r", url: "http://localhost:59999", files: [mapPath] },
        failingFetch,
      );
    } catch (e) {
      err = e;
    }
    expect(err.message).toContain("http://localhost:59999/api/sourcemaps/upload");
    // the bin's Why: guidance scans message + cause + cause.errors — assert the chain survives
    const chain = [err.message, String(err.cause ?? ""), ...(err.cause?.errors ?? []).map(String)].join(" ");
    expect(chain).toMatch(/ECONNREFUSED|fetch failed/);
  });

  it("main wires the command end-to-end", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gp-cli-"));
    const mapPath = join(dir, "app.js.map");
    await writeFile(mapPath, "{}");
    const lines = [];
    const code = await main(
      ["sourcemap", "upload", "--service", "s", "--release", "r", "--url", `http://127.0.0.1:${port}`, mapPath],
      { log: (l) => lines.push(l) },
    );
    expect(code).toBe(0);
    expect(lines[0]).toContain("uploaded 1 sourcemap(s) for s@r");
  });
});
