// Bundles the shop like a production app: minified + external sourcemap.
// The .map is NOT served to browsers by server.js — it is uploaded to the
// symbolicator (npm run upload-sourcemaps), exactly like a real CI pipeline.
//
// It also generates the static GitHub Pages export in ../../docs/ from the very
// same public/index.html. That directory used to be a hand-maintained fork, which
// silently drifted (the published SDK bundle fell a release behind). Deriving it
// here means the Pages demo can only ever be the shop plus the documented deltas.
import { build } from "esbuild";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const docsDir = resolve(repoRoot, "docs");

await build({
  entryPoints: ["src/shop.js"],
  bundle: true,
  minify: true,
  sourcemap: "linked",
  outfile: "public/dist/shop.min.js",
  logLevel: "info",
});

/* ---------------------------------------------------------------------------
 * Static export (docs/) — GitHub Pages serves files, not a backend.
 * Deltas, all of them labelled in the page itself:
 *   1. relative script paths (no leading slash)
 *   2. a fetch shim that answers /api/products from the real catalogue and
 *      plays a clearly-simulated 2.5 s /api/checkout — installed BEFORE the SDK
 *      so Glasspane still wraps it and emits genuine spans/logs
 *   3. an honest "static export" note and the sibling-project links
 *   4. a GLASSPANE hero band above the shop chrome: on Pages this page is the
 *      product's landing page, so it has to say what the product is before the
 *      visitor sees a storefront. Deliberately dark + indigo (the GLASSPANE
 *      brand) so it reads as GLASSPANE *framing* Meridian, never as part of
 *      Meridian's own brand. Locally, `npm start` serves the shop unchanged.
 * ------------------------------------------------------------------------- */
// single source of truth for the catalogue: the literal in server.js
const productLiteral = (await readFile(resolve(here, "server.js"), "utf8")).match(
  /const PRODUCTS = (\[[\s\S]*?\n\]);/,
);
if (!productLiteral) throw new Error("docs export: could not find `const PRODUCTS = [...]` in server.js");
const PRODUCTS = new Function(`return ${productLiteral[1]}`)();

/* GLASSPANE hero band (Pages only). Brand tokens: canvas #0A0B0D, text #EDEDEF,
   secondary #9A9BA3, single accent indigo #5B8DEF (assets/brand/README.md). */
const GP_HERO_CSS = `
    /* ---------- GLASSPANE hero (static export only) ---------- */
    .gp-hero { background: #0A0B0D; color: #EDEDEF; border-bottom: 1px solid rgba(255,255,255,.10); }
    .gp-hero-in { max-width: 1120px; margin: 0 auto; padding: 22px 24px 20px;
                  display: flex; align-items: center; gap: 28px; flex-wrap: wrap; }
    .gp-hero-copy { flex: 1 1 460px; min-width: 0; }
    .gp-wordmark { display: inline-flex; align-items: center; gap: 10px; color: #EDEDEF;
                   text-decoration: none; }
    .gp-wordmark svg { width: 30px; height: 30px; display: block; }
    .gp-wordmark b { font-size: 17px; font-weight: 600; letter-spacing: .17em; }
    .gp-lede { margin: 9px 0 0; font-size: 14px; line-height: 1.5; color: #C9CAD1; max-width: 68ch; }
    .gp-lede b { color: #EDEDEF; font-weight: 600; font-size: 18px; display: block;
                 letter-spacing: -.018em; line-height: 1.3; margin-bottom: 3px; }
    /* One number gets the oversized treatment — the whole SDK, gzipped. The rest
       stay pills, so the band still reads as a frame around Meridian, not a pitch. */
    .gp-stat { flex: 0 0 auto; display: flex; flex-direction: column; gap: 6px;
               padding-left: 26px; border-left: 1px solid rgba(255,255,255,.12); }
    .gp-stat .n { display: flex; align-items: baseline; gap: 7px; }
    .gp-stat b { font-size: 42px; font-weight: 600; line-height: 1; letter-spacing: -.035em;
                 color: #EDEDEF; font-variant-numeric: tabular-nums; }
    .gp-stat i { font-style: normal; font-size: 15px; font-weight: 600; color: #9AC0FF; }
    .gp-stat .lbl { font-size: 10.5px; line-height: 1.35; color: #9A9BA3;
                    text-transform: uppercase; letter-spacing: .07em; white-space: nowrap; }
    .gp-chips { display: flex; flex-wrap: wrap; gap: 7px; margin: 13px 0 0; }
    .gp-chips span { font-size: 11.5px; line-height: 1; color: #C9CAD1; padding: 6px 10px;
                     border: 1px solid rgba(255,255,255,.14); border-radius: 999px;
                     font-variant-numeric: tabular-nums; white-space: nowrap; }
    .gp-actions { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; gap: 9px; }
    .gp-btn { display: inline-block; background: #3B6FE0; color: #fff; font-size: 13.5px;
              font-weight: 600; border-radius: 6px; padding: 10px 17px; text-decoration: none;
              border: 1px solid #3B6FE0; }
    .gp-btn:hover { filter: brightness(1.1); }
    .gp-btn.ghost { background: transparent; color: #C9CAD1; border-color: rgba(255,255,255,.16); }
    .gp-btn.ghost:hover { color: #EDEDEF; filter: none; border-color: rgba(255,255,255,.3); }
    .gp-hint { font-size: 11.5px; color: #9A9BA3; text-align: right; }
    .gp-hint kbd { font-family: ui-monospace, Menlo, monospace; font-size: 11px; color: #C9CAD1;
                   border: 1px solid rgba(255,255,255,.16); border-radius: 4px; padding: 1px 5px; }
    .gp-hero :focus-visible { outline: 2px solid #9AC0FF; outline-offset: 3px; }
    @media (max-width: 760px) {
      .gp-hero-in { padding: 18px 16px 16px; gap: 14px; }
      .gp-lede { font-size: 13px; }
      .gp-lede b { font-size: 16.5px; }
      .gp-stat { flex: 1 1 100%; padding-left: 0; border-left: none;
                 flex-direction: row; align-items: baseline; gap: 12px; }
      .gp-stat b { font-size: 34px; }
      .gp-actions { flex: 1 1 100%; flex-direction: row; align-items: center;
                    justify-content: flex-start; flex-wrap: wrap; gap: 12px; }
      .gp-hint { text-align: left; }
    }
    /* phones: the band must introduce the product without burying the demo below
       the fold — trim the second sentence and the keyboard hint, keep the numbers */
    @media (max-width: 560px) {
      .gp-hero-in { padding: 15px 16px 14px; gap: 12px; }
      .gp-wordmark svg { width: 26px; height: 26px; }
      .gp-wordmark b { font-size: 15px; }
      .gp-lede { font-size: 12.8px; margin-top: 8px; }
      .gp-lede b { font-size: 15.5px; }
      .gp-stat b { font-size: 30px; }
      .gp-stat .lbl { white-space: normal; }
      .gp-lede-more, .gp-hint .gp-keys { display: none; }
      .gp-chips { margin-top: 11px; gap: 6px; }
      .gp-chips span { font-size: 11px; padding: 5px 9px; }
      .gp-btn { padding: 9px 15px; font-size: 13px; }
    }
`;

const GP_HERO_HTML = `  <!-- GLASSPANE hero band — static-export delta (GENERATED by apps/demo-webshop/build.js).
       On GitHub Pages this demo doubles as the product's landing page, so GLASSPANE has to
       introduce itself above Meridian's own storefront chrome. -->
  <header class="gp-hero">
    <div class="gp-hero-in">
      <div class="gp-hero-copy">
        <a class="gp-wordmark" href="https://github.com/vinayaksonthalia/glasspane" aria-label="GLASSPANE — browser RUM for SigNoz">
          <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true" focusable="false">
            <defs><linearGradient id="gp-hero-ray" x1="14" y1="29" x2="50" y2="35" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#5B8DEF"/><stop offset="1" stop-color="#9AC0FF"/></linearGradient></defs>
            <rect x="14" y="16" width="36" height="32" rx="7" fill="#5B8DEF" fill-opacity="0.1" stroke="#5B8DEF" stroke-width="4"/>
            <path d="M19.5 26 L19.5 21.5 A2 2 0 0 1 21.5 19.5 L26 19.5" stroke="#9AC0FF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.8"/>
            <path d="M4 23 L14 29" stroke="#5B8DEF" stroke-width="3.5" stroke-linecap="round" opacity="0.4"/>
            <path d="M50 35 L60 41" stroke="#5B8DEF" stroke-width="3.5" stroke-linecap="round" opacity="0.4"/>
            <path d="M14 29 L50 35" stroke="url(#gp-hero-ray)" stroke-width="4.5" stroke-linecap="round"/>
            <circle cx="32" cy="32" r="3.6" fill="#9AC0FF"/>
          </svg>
          <b>GLASSPANE</b>
        </a>
        <p class="gp-lede"><b>The SDK is running on this page right now.</b> Open DevTools and watch
          your clicks, page loads and Web Vitals become OpenTelemetry.<span class="gp-lede-more">
          The storefront below is Meridian, a demo shop GLASSPANE is instrumenting for SigNoz.</span></p>
        <div class="gp-chips">
          <span>92 offline tests</span>
          <span>3 browser engines verified</span>
          <span>OTLP-native &middot; MIT</span>
        </div>
      </div>
      <div class="gp-stat">
        <span class="n"><b>9.89</b><i>KB gz</i></span>
        <span class="lbl">the whole SDK &middot; gate &le; 15 KB</span>
      </div>
      <div class="gp-actions">
        <a class="gp-btn" id="gp-hero-github" href="https://github.com/vinayaksonthalia/glasspane" target="_blank" rel="noopener">GitHub &rarr;</a>
        <p class="gp-hint">Open DevTools to watch<span class="gp-keys"> &mdash; <kbd>F12</kbd> or <kbd>&#8997;&#8984;J</kbd></span></p>
      </div>
    </div>
  </header>
  <script>
    // Dogfooding: the hero's own GitHub click is reported through the SDK it advertises.
    (function () {
      var el = document.getElementById("gp-hero-github");
      if (!el) return;
      el.addEventListener("click", function () {
        if (window.Glasspane && typeof window.Glasspane.track === "function") {
          window.Glasspane.track("hero.github_click", { "link.destination": "repo" });
        }
      });
    })();
  </script>
`;

/* The family bar: the same block, in the same order, with the same per-tool
   accents on all three published demo pages. Meridian's paper background is
   light, so each accent uses its darker variant here to clear WCAG AA — same
   hues as the dark siblings, not a different palette. */
const FAMILY_BAR_CSS = `
    .family { max-width: 1120px; margin: 0 auto; padding: 16px 24px 30px;
              border-top: 1px solid var(--line); }
    .fam-row { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; margin: 0; }
    .fam { font-size: 12.5px; font-weight: 600; letter-spacing: .14em; text-decoration: none; }
    a.fam:hover { text-decoration: underline; text-underline-offset: 3px; }
    .fam-argus { color: #6D3EE0; } .fam-glasspane { color: #2A63D8; } .fam-telelens { color: #0E7C6E; }
    [aria-current="page"].fam { border-bottom: 1.5px solid currentColor; padding-bottom: 1px; }
    .fam-sep { color: var(--soft); }
    .fam-tag { margin: 6px 0 0; font-size: 12px; color: var(--soft); }
    .fam-note { margin: 8px 0 0; font-size: 12px; color: var(--soft); }
`;

const FAMILY_BAR_HTML = `  <div class="family">
    <p class="fam-row">
      <a class="fam fam-argus" href="https://vinayaksonthalia.github.io/argus/">ARGUS</a>
      <span class="fam-sep" aria-hidden="true">·</span>
      <span class="fam fam-glasspane" aria-current="page">GLASSPANE</span>
      <span class="fam-sep" aria-hidden="true">·</span>
      <a class="fam fam-telelens" href="https://vinayaksonthalia.github.io/telelens/">TELELENS</a>
    </p>
    <p class="fam-tag">Three tools for self-hosted SigNoz — investigate the incident, watch the real browser, price the waste.</p>
    <p class="fam-note">Static export — open DevTools to watch telemetry; checkout is simulated (no backend on Pages).</p>
  </div>
`;

const SHIM = `  <!-- STATIC-EXPORT SHIM (GitHub Pages has no backend). Installed BEFORE the SDK so
       Glasspane still wraps these fetches and emits real spans/logs to the console
       exporter — the network work is simulated, the telemetry around it is genuine.
       GENERATED by apps/demo-webshop/build.js — edit that, not this file. -->
  <script>
  (function () {
    var PRODUCTS = ${JSON.stringify(PRODUCTS)};
    var realFetch = window.fetch ? window.fetch.bind(window) : null;
    function reply(obj, delayMs) {
      var body = JSON.stringify(obj);
      return new Promise(function (resolve) {
        setTimeout(function () {
          resolve(new Response(body, { status: 200, headers: { "Content-Type": "application/json" } }));
        }, delayMs || 0);
      });
    }
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : (input && input.url) || "";
      var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
      if (url.indexOf("/api/products") !== -1 && method === "GET") {
        console.info("[static-demo] GET /api/products intercepted \\u2014 serving the 8-product catalogue from the static bundle (no backend on Pages).");
        return reply(PRODUCTS, 60);
      }
      if (url.indexOf("/api/checkout") !== -1 && method === "POST") {
        console.info("[static-demo] POST /api/checkout intercepted \\u2014 SIMULATED 2.5 s backend. In the real app this is a live slow trace stitched finger \\u2192 fetch \\u2192 backend in SigNoz.");
        return reply({ ok: true, tookMs: 2500, traceparentSeen: false, simulated: true }, 2500);
      }
      if (realFetch) return realFetch(input, init);
      return Promise.reject(new Error("fetch unavailable in static export"));
    };
  })();
  </script>
`;

let html = await readFile(resolve(here, "public/index.html"), "utf8");
const must = (needle) => {
  if (!html.includes(needle)) throw new Error(`docs export: anchor missing from public/index.html → ${needle}`);
};

// 0. mark the file as generated
must("<!doctype html>");
html = html.replace(
  "<!doctype html>",
  "<!doctype html>\n<!-- GENERATED FILE — built from apps/demo-webshop/public/index.html by\n     apps/demo-webshop/build.js (`npm run build -w demo-webshop`). Do not edit by hand. -->",
);

// 1. family bar + GLASSPANE hero (CSS), then the hero band above the shop chrome
must("    /* ---------- responsive ---------- */");
html = html.replace(
  "    /* ---------- responsive ---------- */",
  FAMILY_BAR_CSS + GP_HERO_CSS + "\n    /* ---------- responsive ---------- */",
);
must('  <a class="skip" href="#products-anchor">Skip to the collection</a>\n');
html = html.replace(
  '  <a class="skip" href="#products-anchor">Skip to the collection</a>\n',
  '  <a class="skip" href="#products-anchor">Skip to the collection</a>\n' + GP_HERO_HTML,
);
must("  </footer>\n");
html = html.replace("  </footer>\n", "  </footer>\n" + FAMILY_BAR_HTML);

// 2. honest static-export note in the demo card
must("      events. Every click you make is real telemetry.");
html = html.replace(
  "      events. Every click you make is real telemetry.",
  "      events. Every click you make is real telemetry — <b>open your browser's DevTools console</b>\n" +
    "      to watch each interaction become an OpenTelemetry span.\n" +
    "      <br /><b>Static export note:</b> this page runs with no backend, so <b>Checkout</b> plays a\n" +
    "      clearly-labelled <em>simulated</em> 2.5 s flow (the console logs the interception); everything\n" +
    "      else — the SDK, break-the-cart, rage-clicks, filters, promo codes — is the real thing.",
);

// 3. fetch shim before the SDK, and relative asset paths
must('  <script src="/glasspane.iife.js"></script>');
html = html.replace('  <script src="/glasspane.iife.js"></script>', SHIM + '  <script src="glasspane.iife.js"></script>');
must('  <script src="/dist/shop.min.js"></script>');
html = html.replace('  <script src="/dist/shop.min.js"></script>', '  <script src="shop.min.js"></script>');

// 4. the mode badge has no ?otlp=1 story on Pages
must('      : "telemetry → console (add ?otlp=1 for SigNoz)";');
html = html.replace(
  '      : "telemetry → console (add ?otlp=1 for SigNoz)";',
  '      : "telemetry → console · open DevTools to watch";',
);

await mkdir(docsDir, { recursive: true });
await writeFile(resolve(docsDir, "index.html"), html);
await copyFile(resolve(here, "public/dist/shop.min.js"), resolve(docsDir, "shop.min.js"));
// ship the sourcemap too: the page tells visitors to open DevTools, and without it
// every one of them takes a 404 on shop.min.js.map
await copyFile(resolve(here, "public/dist/shop.min.js.map"), resolve(docsDir, "shop.min.js.map"));
await copyFile(
  resolve(repoRoot, "packages/browser/dist/glasspane.iife.js"),
  resolve(docsDir, "glasspane.iife.js"),
);
console.log("  docs/ static export       index.html + shop.min.js(+.map) + glasspane.iife.js");
