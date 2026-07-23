/** glasspane CLI (FR-7): `glasspane sourcemap upload` for CI, `glasspane init` snippet gen.
 * Zero dependencies — Node 18+ fetch/FormData. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

/* design-system CLI colors (indigo accent, green ok, red error) — NO_COLOR/pipe-safe */
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
export const paint = {
  ok: (s) => (tty ? `\x1b[38;2;61;214;140m${s}\x1b[0m` : s),
  err: (s) => (tty ? `\x1b[38;2;229;72;77m${s}\x1b[0m` : s),
  accent: (s) => (tty ? `\x1b[38;2;91;141;239m${s}\x1b[0m` : s),
  dim: (s) => (tty ? `\x1b[2m${s}\x1b[0m` : s),
};

const HELP = `glasspane — GLASSPANE CLI for SigNoz RUM

Usage:
  glasspane sourcemap upload --service <name> --release <version> [--url <symbolicator>] <files...>
      Upload .map files to the symbolicator, keyed (service.name, service.version).
      --url defaults to $GLASSPANE_SYMBOLICATOR_URL or http://localhost:4319
      Run it in CI right after your production build:
        glasspane sourcemap upload --service webshop --release $GIT_SHA dist/*.map

  glasspane init [--endpoint <otlp>] [--app <name>] [--release <version>] [--src <path>]
      Print the install snippet. Emits a relative /glasspane.iife.js src (build from
      source and serve it yourself — the package is not on npm yet; --src to override).

  glasspane help
`;

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      flags[a.slice(2)] = argv[i + 1];
      i++;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

export async function uploadSourcemaps({ service, release, url, files }, fetchImpl = fetch) {
  if (!service || !release) throw new Error("--service and --release are required");
  if (!files.length) throw new Error("no sourcemap files given");
  const form = new FormData();
  form.set("service", service);
  form.set("release", release);
  for (const f of files) {
    let buf;
    try {
      buf = await readFile(f);
    } catch (e) {
      if (e && e.code === "ENOENT") throw new Error(`sourcemap file not found: ${f}`);
      throw e;
    }
    form.append("sourcemap", new Blob([buf], { type: "application/json" }), basename(f));
  }
  const uploadUrl = url.replace(/\/+$/, "") + "/api/sourcemaps/upload";
  let res;
  try {
    res = await fetchImpl(uploadUrl, { method: "POST", body: form });
  } catch (e) {
    // keep the cause chain (AggregateError inside) but say WHERE we were posting
    throw new Error(`upload to ${uploadUrl} failed: ${e.message}`, { cause: e.cause ?? e });
  }
  if (!res.ok) throw new Error(`upload failed: HTTP ${res.status} ${await res.text().catch(() => "")}`);
  return res.json();
}

export function initSnippet({ endpoint = "http://localhost:4318", app = "web-app", release = "1.0.0", src }) {
  // Not yet on npm/unpkg: serve packages/browser/dist/glasspane.iife.js from your own
  // static path (default "/glasspane.iife.js"), or pass --src for a custom location.
  // After the package is published, the CDN form becomes valid:
  //   <script src="https://unpkg.com/@glasspane/browser/dist/glasspane.iife.js" ...>
  return (
    `<!-- glasspane is not on npm yet — build from source (npm install && npm run build)\n` +
    `     and serve packages/browser/dist/glasspane.iife.js at the src below -->\n` +
    `<script src="${src || "/glasspane.iife.js"}"\n` +
    `        data-endpoint="${endpoint}" data-app="${app}" data-release="${release}"></script>`
  );
}

export async function main(argv, { fetchImpl = fetch, log = console.log } = {}) {
  const [cmd, sub, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help") {
    log(HELP);
    return 0;
  }
  if (cmd === "sourcemap" && sub === "upload") {
    const { flags, positional } = parseArgs(rest);
    const result = await uploadSourcemaps(
      {
        service: flags.service,
        release: flags.release,
        url: flags.url || process.env.GLASSPANE_SYMBOLICATOR_URL || "http://localhost:4319",
        files: positional,
      },
      fetchImpl,
    );
    log(`${paint.ok("✓")} uploaded ${paint.accent(String(result.stored))} sourcemap(s) for ${paint.accent(`${flags.service}@${flags.release}`)}`);
    log(paint.dim(`  errors from this release now symbolicate in-flight (stack.symbolicated=true)`));
    return 0;
  }
  if (cmd === "init") {
    const { flags } = parseArgs([sub, ...rest].filter(Boolean));
    log(initSnippet(flags));
    return 0;
  }
  log(HELP);
  return 1;
}
