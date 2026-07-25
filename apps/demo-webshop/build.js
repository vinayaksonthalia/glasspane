// Bundles the shop like a production app: minified + external sourcemap.
// The .map is NOT served to browsers by server.js — it is uploaded to the
// symbolicator (npm run upload-sourcemaps), exactly like a real CI pipeline.
//
// It also generates the static export in ../../docs/ (deployed to Vercel) from the
// very same public/index.html. That directory used to be a hand-maintained fork, which
// silently drifted (the published SDK bundle fell a release behind). Deriving it
// here means the public demo can only ever be the shop plus the documented deltas.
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
 * Static export (docs/) — a static bundle plus one same-origin Go function
 * (api/symbolicate.go); there is no shop backend behind it.
 * Deltas, all of them labelled in the page itself:
 *   1. relative script paths (no leading slash)
 *   2. a fetch shim that answers /api/products from the real catalogue and
 *      plays a clearly-simulated 2.5 s /api/checkout — installed BEFORE the SDK
 *      so Glasspane still wraps it and emits genuine spans/logs
 *   3. an honest "static export" note and the sibling-project links
 *   4. a GLASSPANE hero band above the shop chrome: in the static export this page is the
 *      product's landing page, so it has to say what the product is before the
 *      visitor sees a storefront. Deliberately dark + indigo (the GLASSPANE
 *      brand) so it reads as GLASSPANE *framing* Meridian, never as part of
 *      Meridian's own brand. Locally, `npm start` serves the shop unchanged.
 *   5. the LIVE TELEMETRY drawer: a visitor to the public demo has no reason to open
 *      DevTools, so the product's whole output used to be invisible. The drawer
 *      taps the SDK's own console exporter (console.log is wrapped BEFORE the
 *      SDK loads) and renders the exact OTLP batches it prints — same events,
 *      same order, same attributes, on the page. It fabricates nothing.
 *   6. flushIntervalMs: 900 for the static export only, so a visitor doesn't
 *      wait out the 5 s default batch window between an action and its row.
 *   7. live symbolication: when SYMBOLICATOR_URL below is set, the drawer asks
 *      that service to resolve a minified error frame and shows the answer.
 *      Unset — or unreachable, or unresolved — and the honest "no symbolicator
 *      running" note stands. The frame is never invented locally.
 * ------------------------------------------------------------------------- */

/* ---------------------------------------------------------------------------
 * Live symbolication endpoint for the static export.
 *
 * A literal, not an env read, on purpose: docs/ is committed, and the build has
 * to be byte-identical whatever environment runs it. Empty string means "no
 * symbolicator wired" — the drawer keeps the honest note it has always shown.
 *
 * The deployed value is a SAME-ORIGIN path, served by the function generated
 * into docs/api/ below. Same origin means no CORS, no preflight, no second host
 * to keep awake — the symbolicator is part of the page's own deployment.
 *
 * The service/release pair must match the SDK's init in public/index.html and
 * the map the symbolicator was given (npm run upload-sourcemaps).
 * ------------------------------------------------------------------------- */
const SYMBOLICATOR_URL = "/api/symbolicate";
const SYMBOLICATOR_SERVICE = "meridian-web";
const SYMBOLICATOR_RELEASE = "1.4.2";
// single source of truth for the catalogue: the literal in server.js
const productLiteral = (await readFile(resolve(here, "server.js"), "utf8")).match(
  /const PRODUCTS = (\[[\s\S]*?\n\]);/,
);
if (!productLiteral) throw new Error("docs export: could not find `const PRODUCTS = [...]` in server.js");
const PRODUCTS = new Function(`return ${productLiteral[1]}`)();

/* ---------------------------------------------------------------------------
 * GLASSPANE chrome tokens (static export only).
 *
 * The page is two worlds and the whole skin exists to keep them apart: Meridian
 * is the specimen — warm cream, sans, rounded — and it is NOT touched by any
 * token below. GLASSPANE is the instrument looking at it: glass, monospace,
 * square corners, one accent. Every GLASSPANE surface (rail, readout drawer,
 * tour card) reads exclusively from --gp-*, which is what makes a theme toggle
 * possible without the storefront so much as flickering.
 *
 * Two themes, both measured against the surface each token actually lands on
 * (the glass composited over Meridian's #FAF9F7 paper, not over pure black):
 *   dark glass  #232428 effective — ink 15.7:1 · dim 6.0:1 · faint 4.5:1 · data 5.1:1
 *   light glass #DDE0E8 effective — ink 13.7:1 · dim 6.0:1 · faint 4.5:1 · data 4.6:1
 * ------------------------------------------------------------------------- */
const GP_TOKENS_CSS = `
    /* ---------- GLASSPANE chrome tokens (static export only) ---------- */
    :root {
      --gp-glass: rgba(12,13,17,.90); --gp-glass-solid: #17181C;
      --gp-ink: #ECEDF1; --gp-dim: #A0A2AB; --gp-faint: #8A8C95;
      --gp-rule: rgba(255,255,255,.13); --gp-rule-soft: rgba(255,255,255,.07);
      --gp-data: #5B8DEF; --gp-data-lift: #9AC0FF;
      --gp-bad: #FF6369; --gp-warn: #F5A623; --gp-good: #3DD68C;
      --gp-wash: rgba(255,255,255,.05);
    }
    /* A visitor whose OS says "light" gets the light instrument unless they say
       otherwise in the rail; dark glass is the default everywhere else. */
    @media (prefers-color-scheme: light) {
      :root:not([data-gp-theme]) {
        --gp-glass: rgba(219,222,230,.92); --gp-glass-solid: #DDE0E8;
        --gp-ink: #16181D; --gp-dim: #4E515A; --gp-faint: #61646E;
        --gp-rule: rgba(20,22,28,.17); --gp-rule-soft: rgba(20,22,28,.09);
        --gp-data: #2E5FBF; --gp-data-lift: #24509F;
        --gp-bad: #B4292E; --gp-warn: #7A5406; --gp-good: #12653E;
        --gp-wash: rgba(20,22,28,.045);
      }
    }
    :root[data-gp-theme="light"] {
      --gp-glass: rgba(219,222,230,.92); --gp-glass-solid: #DDE0E8;
      --gp-ink: #16181D; --gp-dim: #4E515A; --gp-faint: #61646E;
      --gp-rule: rgba(20,22,28,.17); --gp-rule-soft: rgba(20,22,28,.09);
      --gp-data: #2E5FBF; --gp-data-lift: #24509F;
      --gp-bad: #B4292E; --gp-warn: #7A5406; --gp-good: #12653E;
      --gp-wash: rgba(20,22,28,.045);
    }
    /* Glass is a material, not a colour: where the browser can't blur, the
       surface goes solid rather than translucent, so contrast never degrades. */
    @supports not ((backdrop-filter: blur(2px)) or (-webkit-backdrop-filter: blur(2px))) {
      :root { --gp-glass: var(--gp-glass-solid); }
    }
`;

/* ---------------------------------------------------------------------------
 * The instrument rail (static export only) — what used to be a marketing hero.
 *
 * In the public static export this demo doubles as the product's landing page, so GLASSPANE
 * still has to say what it is. It says it in one line, in the vernacular of the
 * thing it is: a microscope stage plate over the specimen. Small-caps mono,
 * hairlines, one number, no filled buttons, no chips. Everything the old band
 * carried as decoration now lives in the tour, which is where an explanation
 * belongs.
 * ------------------------------------------------------------------------- */
const GP_RAIL_CSS = `
    /* ---------- GLASSPANE instrument rail (static export only) ---------- */
    .gp-rail { position: relative; background: var(--gp-glass); color: var(--gp-ink);
               -webkit-backdrop-filter: blur(26px) saturate(140%);
               backdrop-filter: blur(26px) saturate(140%);
               border-bottom: 1px solid var(--gp-rule);
               font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
    .gp-rail-in { display: flex; align-items: center; gap: 0;
                  padding: 0 24px; min-height: 52px; }
    /* Small-caps mono is the whole voice of the chrome: no sans appears anywhere
       inside a GLASSPANE surface, which is what stops the rail reading as a nav. */
    .gp-rail b, .gp-rail a, .gp-rail button, .gp-rail span { letter-spacing: .16em;
              text-transform: uppercase; font-size: 10px; font-weight: 500; line-height: 1; }
    .gp-name { color: var(--gp-ink); text-decoration: none; letter-spacing: .26em !important;
               font-weight: 600 !important; white-space: nowrap; }
    .gp-name:hover { color: var(--gp-data-lift); }
    .gp-arw { letter-spacing: 0 !important; margin-left: 5px; color: var(--gp-faint); }
    .gp-name:hover .gp-arw { color: inherit; }
    .gp-rule { width: 1px; height: 15px; background: var(--gp-rule); flex: 0 0 auto;
               margin: 0 15px; }
    .gp-say { color: var(--gp-faint); white-space: nowrap; }
    /* The one number, set off-axis: it sits between the label and the readout
       controls rather than centred, and it is the only thing on the rail
       allowed above 10px. */
    .gp-num { display: inline-flex; align-items: baseline; gap: 7px; flex: 0 0 auto;
              margin-left: 20px; }
    .gp-num b { font-size: 28px !important; font-weight: 500 !important;
                letter-spacing: -.02em !important; text-transform: none !important;
                font-variant-numeric: tabular-nums; color: var(--gp-ink); }
    .gp-num span { color: var(--gp-faint); }
    .gp-rail-sp { flex: 1 1 auto; min-width: 12px; }
    .gp-ctl { display: inline-flex; align-items: center; gap: 8px; flex: 0 0 auto; }
    .gp-link { color: var(--gp-dim); text-decoration: none; background: transparent;
               border: 0; padding: 8px 10px; cursor: pointer; font-family: inherit;
               white-space: nowrap; }
    .gp-link:hover { color: var(--gp-ink); }
    /* The single boxed control on the rail — outlined, never filled. It is the
       live count, so the box is a readout window, not a call to action. */
    .gp-live { display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
               font-family: inherit; background: transparent; color: var(--gp-ink);
               border: 1px solid var(--gp-rule); border-radius: 0; padding: 8px 11px;
               white-space: nowrap; }
    .gp-live:hover { border-color: var(--gp-data); }
    .gp-live b { color: var(--gp-data-lift); font-variant-numeric: tabular-nums;
                 letter-spacing: .06em !important; }
    .gp-theme { width: 30px; height: 28px; padding: 0; display: inline-flex;
                align-items: center; justify-content: center; }
    .gp-theme svg { width: 13px; height: 13px; display: block; fill: none;
                    stroke: currentColor; stroke-width: 1.6; }
    .gp-rail :focus-visible { outline: 2px solid var(--gp-data-lift); outline-offset: 2px; }
    /* The tick: when a batch lands, a 1px line sweeps the rail's bottom hairline
       once. It is the only motion GLASSPANE's chrome ever makes. */
    .gp-tick { position: absolute; left: 0; bottom: -1px; height: 1px; width: 22%;
               background: linear-gradient(90deg, transparent, var(--gp-data), transparent);
               opacity: 0; pointer-events: none; }
    .gp-tick.on { animation: gp-tick-sweep .62s linear 1; }
    @keyframes gp-tick-sweep {
      0% { opacity: 0; transform: translateX(-10%); }
      18% { opacity: 1; } 82% { opacity: 1; }
      100% { opacity: 0; transform: translateX(440%); }
    }
    @media (prefers-reduced-motion: reduce) {
      .gp-tick { width: 100%; }
      .gp-tick.on { animation: gp-tick-blink .5s steps(2, end) 1; }
      @keyframes gp-tick-blink { 0%, 100% { opacity: 0; } 50% { opacity: .8; } }
    }
    /* Narrow: the rail sheds words, never the number and never the readout. */
    @media (max-width: 1080px) { .gp-say-long { display: none; } }
    @media (max-width: 860px) {
      .gp-rail-in { padding: 0 16px; min-height: 48px; }
      .gp-say, .gp-num + .gp-rule { display: none; }
      .gp-num { margin-left: 14px; }
      .gp-num b { font-size: 24px !important; }
      .gp-link { padding: 8px 7px; }
    }
    @media (max-width: 560px) {
      .gp-rail-in { flex-wrap: wrap; gap: 0 4px; padding: 8px 14px 9px; }
      .gp-num { margin-left: auto; }
      .gp-num b { font-size: 21px !important; }
      .gp-rail-sp { flex-basis: 100%; min-width: 0; height: 7px; }
      .gp-ctl { flex: 1 1 100%; justify-content: space-between; gap: 4px; }
    }
`;

const GP_RAIL_HTML = `  <!-- GLASSPANE instrument rail — static-export delta (GENERATED by apps/demo-webshop/build.js).
       One line of instrument type over the specimen: what this is, how big it is, and the
       live readout. The explanation lives in the tour, not in the band. -->
  <header class="gp-rail">
    <div class="gp-rail-in">
      <a class="gp-name" id="gp-hero-github" href="https://github.com/vinayaksonthalia/glasspane" target="_blank" rel="noopener" aria-label="GLASSPANE — browser RUM for SigNoz, on GitHub">GLASSPANE<span class="gp-arw" aria-hidden="true">&#8599;</span></a>
      <span class="gp-num"><b>9.89</b><span>KB gzipped</span></span>
      <span class="gp-rule" aria-hidden="true"></span>
      <span class="gp-say">Observing this page<span class="gp-say-long"> &mdash; every click below becomes telemetry</span></span>
      <span class="gp-rail-sp" aria-hidden="true"></span>
      <span class="gp-ctl">
        <button class="gp-live" id="gp-live" type="button"><span class="gp-tp-dot" aria-hidden="true"></span><span>Live &mdash; <b id="gp-live-n">0</b> events</span></button>
        <button class="gp-link gp-tour-open" id="gp-tour-start" type="button">What is this?</button>
        <button class="gp-link gp-theme" id="gp-theme" type="button" aria-pressed="false" aria-label="Use the light instrument theme">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><path d="M12 5v14" /><path d="M12 5a7 7 0 0 1 0 14z" fill="currentColor" stroke="none"/></svg>
        </button>
      </span>
    </div>
    <span class="gp-tick" id="gp-tick" aria-hidden="true"></span>
  </header>
  <script>
    // Dogfooding: the wordmark is the repo link, and its click is reported through
    // the SDK it advertises.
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

/* The theme switch. It governs GLASSPANE's chrome only — the storefront below is
   the specimen and stays its warm cream in both settings, which is the point of
   scoping every chrome colour to a --gp-* token. Runs in <head> so a returning
   visitor never sees the default theme flash before their own. */
const GP_THEME_JS = `  <script>
  /* GLASSPANE theme switch — GENERATED by apps/demo-webshop/build.js. */
  (function () {
    var KEY = "gp-theme";
    var root = document.documentElement;
    try {
      var saved = localStorage.getItem(KEY);
      if (saved === "light" || saved === "dark") root.setAttribute("data-gp-theme", saved);
    } catch (e) { /* private mode: fall back to the OS preference */ }
    function current() {
      var set = root.getAttribute("data-gp-theme");
      if (set) return set;
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light" : "dark";
    }
    function label(btn) {
      var light = current() === "light";
      btn.setAttribute("aria-pressed", light ? "true" : "false");
      btn.setAttribute("aria-label", light
        ? "Use the dark instrument theme" : "Use the light instrument theme");
    }
    document.addEventListener("DOMContentLoaded", function () {
      var btn = document.getElementById("gp-theme");
      if (!btn) return;
      label(btn);
      btn.addEventListener("click", function () {
        var next = current() === "light" ? "dark" : "light";
        root.setAttribute("data-gp-theme", next);
        try { localStorage.setItem(KEY, next); } catch (e) {}
        label(btn);
        if (window.Glasspane && typeof window.Glasspane.track === "function") {
          window.Glasspane.track("chrome.theme_switch", { "chrome.theme": next });
        }
      });
    });
  })();
  </script>
`;

/* ---------------------------------------------------------------------------
 * LIVE TELEMETRY drawer (static export only).
 *
 * Mechanism, and the only one that would be honest: the SDK's console exporter
 * already prints every batch it would have POSTed to SigNoz —
 *   console.log("[glasspane] /v1/traces (3 events)", <OTLP JSON>)
 * — so the drawer wraps console.log BEFORE the SDK script tag and renders those
 * very payloads. Nothing is simulated, nothing is re-derived from DOM events:
 * every row is decoded out of the OTLP that the SDK produced, which is why the
 * panel and the DevTools console always agree. The SDK is untouched.
 *
 * Skin: the readout of the instrument. Glass (backdrop-filter over the live
 * storefront), hairline rules instead of boxes, mono throughout, square corners
 * everywhere — a measuring surface has no rounded pills on it. Attributes that
 * used to be chips are now plain mono text separated by rules; colour appears
 * only where a severity is real. Tokens are the shared --gp-* set above, so the
 * rail's theme switch carries the readout with it.
 * ------------------------------------------------------------------------- */
const GP_PANEL_CSS = `
    /* ---------- GLASSPANE live-telemetry readout (static export only) ---------- */
    .gp-tp { position: fixed; z-index: 65; right: 0; top: 0; bottom: 0; width: 396px;
             background: var(--gp-glass); color: var(--gp-ink);
             -webkit-backdrop-filter: blur(26px) saturate(140%);
             backdrop-filter: blur(26px) saturate(140%);
             display: flex; flex-direction: column;
             border-left: 1px solid var(--gp-rule);
             font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
             transform: translateX(102%); transition: transform .3s cubic-bezier(.4,0,.2,1); }
    .gp-tp[data-open="1"] { transform: none; }
    body.gp-tp-open { padding-right: 396px; }
    .gp-tp-hd { padding: 13px 15px 12px; border-bottom: 1px solid var(--gp-rule);
                display: flex; align-items: flex-start; gap: 10px; }
    .gp-tp-hd h2 { margin: 0; font-size: 10px; font-weight: 600; letter-spacing: .18em;
                   text-transform: uppercase;
                   display: flex; align-items: center; gap: 8px; color: var(--gp-ink); }
    .gp-tp-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--gp-good);
                 box-shadow: 0 0 0 3px color-mix(in srgb, var(--gp-good) 16%, transparent);
                 flex: 0 0 auto; }
    .gp-tp-hd p { margin: 7px 0 0; font-size: 11px; line-height: 1.5; color: var(--gp-faint); }
    .gp-tp-count { font-variant-numeric: tabular-nums; color: var(--gp-data-lift); }
    .gp-tp-x { margin-left: auto; flex: 0 0 auto; background: transparent; color: var(--gp-faint);
               border: 1px solid var(--gp-rule); border-radius: 0; width: 24px;
               height: 24px; font-size: 14px; line-height: 1; cursor: pointer; padding: 0; }
    .gp-tp-x:hover { color: var(--gp-ink); border-color: var(--gp-data); }
    /* guided loop — same mechanics, no circles: the step number is just a number */
    .gp-tp-try { padding: 11px 15px 12px; background: var(--gp-wash);
                 border-bottom: 1px solid var(--gp-rule); }
    .gp-tp-tryh { display: flex; width: 100%; align-items: center; justify-content: space-between;
                  gap: 10px; margin: 0; padding: 0; background: transparent; border: 0;
                  cursor: pointer; font-family: inherit; font-size: 10px; font-weight: 600;
                  letter-spacing: .16em; text-transform: uppercase; color: var(--gp-faint); }
    .gp-tp-tryh:hover { color: var(--gp-dim); }
    .gp-tp-tryh .gp-tp-tryn { letter-spacing: .08em; font-variant-numeric: tabular-nums; }
    .gp-tp-try.done .gp-tp-tryh .gp-tp-tryn { color: var(--gp-good); }
    .gp-tp-try ol[hidden] { display: none; }
    .gp-tp-try ol { list-style: none; margin: 9px 0 0; padding: 0; display: grid; gap: 0; }
    .gp-tp-try li { display: flex; align-items: baseline; gap: 10px; font-size: 11.5px;
                    line-height: 1.4; color: var(--gp-faint); padding: 5px 0;
                    border-top: 1px solid var(--gp-rule-soft); }
    .gp-tp-try li:first-child { border-top: 0; }
    .gp-tp-try li b { font-weight: 600; color: var(--gp-dim); }
    .gp-tp-try .k { flex: 0 0 auto; width: 12px; text-align: right; color: var(--gp-faint);
                    font-size: 10px; font-variant-numeric: tabular-nums; }
    .gp-tp-try li.done { color: var(--gp-dim); }
    .gp-tp-try li.done b { color: var(--gp-ink); }
    .gp-tp-try li.done .k { color: var(--gp-good); font-size: 0; }
    .gp-tp-try li.done .k::after { content: "\\2713"; font-size: 11px; }
    /* stream */
    .gp-tp-stream { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden;
                    overscroll-behavior: contain; }
    .gp-tp-empty { padding: 18px 15px; font-size: 11.5px; line-height: 1.55; color: var(--gp-faint); }
    /* a flush is a ruled break in the tape, not a tinted band */
    .gp-tp-flush { display: flex; align-items: center; gap: 9px;
                   padding: 11px 15px 4px; font-size: 9.5px; line-height: 1.4;
                   letter-spacing: .16em; text-transform: uppercase; color: var(--gp-faint); }
    .gp-tp-flush::after { content: ""; flex: 1 1 auto; height: 1px; background: var(--gp-rule); }
    .gp-tp-row { padding: 7px 15px 8px; border-bottom: 1px solid var(--gp-rule-soft); }
    .gp-tp-l1 { display: flex; align-items: baseline; gap: 9px; }
    .gp-tp-time { font-size: 10px; color: var(--gp-faint);
                  font-variant-numeric: tabular-nums; flex: 0 0 auto; }
    /* the badge is a 2px tick of the signal's colour, then the word — no box */
    .gp-tp-badge { flex: 0 0 auto; font-size: 9px; font-weight: 600; letter-spacing: .13em;
                   text-transform: uppercase; padding: 0 0 0 6px;
                   border-left: 2px solid currentColor; }
    .gp-tp-name { font-size: 12px; line-height: 1.45; color: var(--gp-ink);
                  min-width: 0; overflow-wrap: anywhere; }
    /* attributes: mono text on hairline separators, no fills, no radii */
    .gp-tp-chips { display: flex; flex-wrap: wrap; margin: 5px 0 0; padding-left: 61px;
                   column-gap: 0; row-gap: 2px; }
    .gp-tp-chips span { font-size: 10px; line-height: 1.5; color: var(--gp-faint);
                        padding: 0 8px; border-left: 1px solid var(--gp-rule);
                        overflow-wrap: anywhere; }
    .gp-tp-chips span:first-child { padding-left: 0; border-left: 0; }
    .gp-tp-chips span.warn { color: var(--gp-warn); }
    .gp-tp-chips span.bad { color: var(--gp-bad); }
    .gp-tp-chips span.good { color: var(--gp-good); }
    .gp-tp-note { margin: 7px 0 0 61px; font-size: 10px; line-height: 1.55; color: var(--gp-dim);
                  border-left: 2px solid var(--gp-bad); padding-left: 9px; }
    /* A note the symbolicator answered: the rule turns from "unresolved" red to
       the instrument's own colour, because the frame is now readable. */
    .gp-tp-note-live { border-left-color: var(--gp-good); color: var(--gp-ink); }
    .gp-tp-c-span { color: var(--gp-data); } .gp-tp-c-http { color: var(--gp-data-lift); }
    .gp-tp-c-event { color: var(--gp-good); } .gp-tp-c-error { color: var(--gp-bad); }
    .gp-tp-c-vital { color: var(--gp-warn); } .gp-tp-c-metric { color: var(--gp-dim); }
    /* footer + toggle */
    .gp-tp-ft { padding: 10px 15px 12px; border-top: 1px solid var(--gp-rule);
                font-size: 10px; line-height: 1.6; color: var(--gp-faint);
                background: var(--gp-wash); }
    .gp-tp-ft b { color: var(--gp-dim); font-weight: 600; }
    .gp-tp-toggle { position: fixed; z-index: 66; right: 18px; bottom: 18px;
                    display: inline-flex; align-items: center; gap: 9px; cursor: pointer;
                    background: var(--gp-glass); color: var(--gp-ink); font-size: 10px;
                    font-weight: 600; letter-spacing: .16em; text-transform: uppercase;
                    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
                    -webkit-backdrop-filter: blur(20px) saturate(140%);
                    backdrop-filter: blur(20px) saturate(140%);
                    border: 1px solid var(--gp-rule); border-radius: 0; padding: 11px 15px;
                    box-shadow: 0 10px 30px rgba(0,0,0,.22); }
    .gp-tp-toggle:hover { border-color: var(--gp-data); }
    .gp-tp-toggle .n { color: var(--gp-data-lift); font-variant-numeric: tabular-nums;
                       letter-spacing: .08em; }
    body.gp-tp-open .gp-tp-toggle { display: none; }
    .gp-tp-toggle.pulse .gp-tp-dot { animation: gp-tp-pulse 1.4s ease-in-out 3; }
    @keyframes gp-tp-pulse {
      0%, 100% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--gp-good) 16%, transparent); }
      50% { box-shadow: 0 0 0 7px color-mix(in srgb, var(--gp-good) 5%, transparent); } }
    @media (prefers-reduced-motion: reduce) {
      .gp-tp { transition: none; }
      .gp-tp-toggle.pulse .gp-tp-dot { animation: none; }
    }
    .gp-tp :focus-visible, .gp-tp-toggle:focus-visible { outline: 2px solid var(--gp-data-lift);
                                                         outline-offset: 2px; }
    /* phones + narrow: bottom sheet, and the page keeps room to scroll under it */
    @media (max-width: 980px) {
      /* a sheet, not a takeover: it keeps just over half the phone screen for the shop
         itself, because the guided loop needs the cart buttons reachable */
      .gp-tp { left: 0; right: 0; top: auto; bottom: 0; width: auto; height: 46vh;
               max-height: 420px; border-left: none; border-radius: 0;
               border-top: 1px solid var(--gp-rule);
               box-shadow: 0 -16px 44px rgba(0,0,0,.26); transform: translateY(103%); }
      body.gp-tp-open { padding-right: 0; padding-bottom: 48vh; }
      .gp-tp-toggle { left: 12px; right: 12px; bottom: 12px; justify-content: center; }
      .gp-tp-chips, .gp-tp-note { padding-left: 0; margin-left: 0; }
      /* every pixel the chrome gives back is a pixel of stream */
      .gp-tp-hd { padding: 11px 14px 9px; }
      .gp-tp-try { padding: 9px 14px 10px; }
      .gp-tp-try ol { margin-top: 7px; }
      .gp-tp-try li { font-size: 11px; }
      .gp-tp-ft { padding: 9px 14px 10px; font-size: 9.5px; }
    }
`;

const GP_PANEL_HTML = `  <!-- GLASSPANE live-telemetry drawer — static-export delta (GENERATED by
       apps/demo-webshop/build.js). Rows are decoded from the SDK's own console-exporter
       batches; the page never invents an event. -->
  <button class="gp-tp-toggle" id="gp-tp-toggle" aria-controls="gp-tp" aria-expanded="false">
    <span class="gp-tp-dot" aria-hidden="true"></span><span>Live telemetry &mdash; <span class="n" id="gp-tp-toggle-n">0</span> events</span>
  </button>
  <aside class="gp-tp" id="gp-tp" data-open="0" aria-label="Live telemetry from the GLASSPANE SDK">
    <div class="gp-tp-hd">
      <div>
        <h2><span class="gp-tp-dot" aria-hidden="true"></span>Live telemetry</h2>
        <p>The SDK's own OpenTelemetry batches &mdash;
           <span class="gp-tp-count" id="gp-tp-count">0</span> events this session.</p>
      </div>
      <button class="gp-tp-x" id="gp-tp-close" aria-label="Close the live telemetry panel">&times;</button>
    </div>
    <div class="gp-tp-try">
      <button class="gp-tp-tryh" id="gp-tp-tryh" aria-expanded="true" aria-controls="gp-tp-steps">
        <span>Try this &mdash; 30 seconds</span><span class="gp-tp-tryn" id="gp-tp-tryn">0/4</span>
      </button>
      <ol id="gp-tp-steps">
        <li data-step="cart"><span class="k" aria-hidden="true">1</span><span>Add anything to the cart</span></li>
        <li data-step="checkout"><span class="k" aria-hidden="true">2</span><span>Press <b>Checkout</b> (a slow 2.5&nbsp;s call)</span></li>
        <li data-step="error"><span class="k" aria-hidden="true">3</span><span>Press <b>Break the cart</b></span></li>
        <li data-step="rage"><span class="k" aria-hidden="true">4</span><span>Rage-click <b>Track my order</b> 4&times; fast</span></li>
      </ol>
    </div>
    <div class="gp-tp-stream" id="gp-tp-stream" tabindex="0" role="log" aria-live="polite" aria-label="Telemetry event stream">
      <p class="gp-tp-empty" id="gp-tp-empty">Waiting for the first batch. The SDK buffers events and
         flushes on a timer, so rows arrive in batches &mdash; exactly as they would be POSTed to SigNoz.</p>
    </div>
    <p class="gp-tp-ft"><b>Nothing here is staged.</b> Every row is decoded from the OTLP payload the
       SDK prints to the console &mdash; open DevTools to see the same batches, byte for byte.
       With <span style="font-family:ui-monospace,Menlo,monospace">endpoint</span> set, these go to
       SigNoz instead.</p>
  </aside>
`;

/* Installed BEFORE the SDK: wrap console.log, capture only the SDK's own exporter
   lines, keep the original console behaviour intact. */
const GP_PANEL_TAP = `  <!-- GLASSPANE panel tap — GENERATED by apps/demo-webshop/build.js. Wraps console.log
       before the SDK loads so the drawer can render the exporter's real OTLP batches. -->
  <script>
  (function () {
    var pending = [];
    var stream = { pending: pending, sink: null };
    window.__gpStream = stream;
    /* The page's own fetch, captured BEFORE the SDK wraps it. The drawer uses
       this one to ask the symbolicator about an error, so that request stays
       out of the telemetry it is displaying — otherwise every error would spawn
       an HTTP span for the lookup that explains it. */
    stream.rawFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
    var orig = console.log;
    console.log = function () {
      try {
        var head = arguments[0];
        if (typeof head === "string" && arguments.length > 1) {
          var m = head.match(/^\\[glasspane\\] (beacon )?(\\/v1\\/[a-z]+) \\((\\d+) events?\\)$/);
          if (m) {
            var batch = { path: m[2], beacon: !!m[1], count: Number(m[3]), body: arguments[1] };
            if (stream.sink) stream.sink(batch); else pending.push(batch);
          }
        }
      } catch (e) { /* a demo panel must never break the page */ }
      return orig.apply(console, arguments);
    };
  })();
  </script>
`;

const GP_PANEL_JS = `  <script>
  /* GLASSPANE live-telemetry drawer — GENERATED by apps/demo-webshop/build.js.
     Decodes the SDK's OTLP batches (traces / logs / metrics) into rows. */
  (function () {
    var stream = window.__gpStream;
    var panel = document.getElementById("gp-tp");
    if (!stream || !panel) return;
    /* Live symbolication target — baked in by build.js. "" = none wired. */
    var SYM_URL = ${JSON.stringify(SYMBOLICATOR_URL)};
    var SYM_SVC = ${JSON.stringify(SYMBOLICATOR_SERVICE)};
    var SYM_REL = ${JSON.stringify(SYMBOLICATOR_RELEASE)};
    var toggle = document.getElementById("gp-tp-toggle");
    var closeBtn = document.getElementById("gp-tp-close");
    var list = document.getElementById("gp-tp-stream");
    var empty = document.getElementById("gp-tp-empty");
    var countEl = document.getElementById("gp-tp-count");
    var toggleN = document.getElementById("gp-tp-toggle-n");
    var heroN = document.getElementById("gp-live-n");
    var heroBtn = document.getElementById("gp-live");
    var stepEls = {};
    [].forEach.call(document.querySelectorAll("#gp-tp-steps li"), function (li) {
      stepEls[li.getAttribute("data-step")] = li;
    });
    var steps = document.getElementById("gp-tp-steps");
    var tryBox = steps.parentNode;
    var tryHd = document.getElementById("gp-tp-tryh");
    var tryN = document.getElementById("gp-tp-tryn");
    function setTry(on) {
      steps.hidden = !on;
      tryHd.setAttribute("aria-expanded", on ? "true" : "false");
    }
    tryHd.addEventListener("click", function () { setTry(steps.hidden); });

    var MAX_ROWS = 240;
    var total = 0, opened = false, userClosed = false;

    function setOpen(on) {
      panel.setAttribute("data-open", on ? "1" : "0");
      document.body.classList.toggle("gp-tp-open", on);
      toggle.setAttribute("aria-expanded", on ? "true" : "false");
      opened = on;
      if (on) { toggle.classList.remove("pulse"); list.scrollTop = list.scrollHeight; }
    }
    toggle.addEventListener("click", function () { setOpen(true); });
    if (heroBtn) heroBtn.addEventListener("click", function () {
      setOpen(true);
      if (panel.scrollIntoView && window.innerWidth <= 980) panel.scrollIntoView({ block: "nearest" });
    });
    closeBtn.addEventListener("click", function () { userClosed = true; setOpen(false); toggle.focus(); });
    // capture phase on purpose: the shop's own Escape handler bubbles, so listening
    // first is the only way to see whether its dialog is still open — otherwise one
    // Escape closes the dialog AND this panel.
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape" || !opened) return;
      var modal = document.getElementById("order-modal");
      if (modal && !modal.hidden) return; // the shop's dialog owns Escape first
      userClosed = true; setOpen(false); toggle.focus();
    }, true);

    /* ---- OTLP decoding (mirrors packages/browser/src/otlp.ts encoders) ---- */
    function attrs(list) {
      var out = {};
      (list || []).forEach(function (kv) {
        var v = kv.value || {};
        out[kv.key] = v.stringValue !== undefined ? v.stringValue
          : v.boolValue !== undefined ? v.boolValue
          : v.intValue !== undefined ? Number(v.intValue)
          : v.doubleValue;
      });
      return out;
    }
    function toMs(nano) { return nano ? Math.round(Number(nano) / 1e6) : Date.now(); }
    function clock(t) {
      var d = new Date(t), p = function (n, w) { return String(n).padStart(w, "0"); };
      return p(d.getHours(), 2) + ":" + p(d.getMinutes(), 2) + ":" + p(d.getSeconds(), 2)
             + "." + p(d.getMilliseconds(), 3);
    }
    function cut(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n) + "\\u2026" : s; }
    function num(v) { return Math.round(Number(v) * 100) / 100; }
    function path(u) { try { return new URL(u, location.href).pathname; } catch (e) { return u; } }

    function spanRows(body, rows) {
      (body.resourceSpans || []).forEach(function (rs) {
        (rs.scopeSpans || []).forEach(function (ss) {
          (ss.spans || []).forEach(function (sp) {
            var a = attrs(sp.attributes), chips = [], note = "", kind = "span";
            var dur = Math.max(0, toMs(sp.endTimeUnixNano) - toMs(sp.startTimeUnixNano));
            if (a["event.custom"]) kind = "event";
            if (/^HTTP /.test(sp.name)) {
              kind = "http";
              chips.push({ t: "traceparent 00-" + cut(sp.traceId, 10) + "-" + cut(sp.spanId, 8) + "-01" });
              if (a["url.full"]) chips.push({ t: path(a["url.full"]) });
              if (a["http.response.status_code"]) {
                chips.push({ t: "status " + a["http.response.status_code"],
                             c: Number(a["http.response.status_code"]) >= 400 ? "bad" : "good" });
              }
            }
            if (a["interaction.rage_click"]) { chips.push({ t: "rage_click", c: "warn" }); }
            if (a["interaction.dead_click"]) { chips.push({ t: "dead_click", c: "warn" }); }
            if (a["interaction.target"]) chips.push({ t: "target " + cut(a["interaction.target"], 26) });
            if (a["interaction.request_count"] !== undefined) {
              chips.push({ t: "requests " + a["interaction.request_count"] });
            }
            if (a["page.load.dom_interactive_ms"] !== undefined) {
              chips.push({ t: "dom_interactive " + a["page.load.dom_interactive_ms"] + "ms" });
            }
            ["cart.item", "order.id", "order.total", "filter.category", "promo.valid",
             "search.results", "newsletter.valid"].forEach(function (k) {
              if (a[k] !== undefined) chips.push({ t: k + " " + cut(a[k], 22) });
            });
            if (dur) chips.unshift({ t: dur + "ms" });
            chips.push({ t: "trace " + cut(sp.traceId, 10) });
            if (a["session.id"]) chips.push({ t: "session " + cut(a["session.id"], 8) });
            if (sp.status && sp.status.code === 2) chips.push({ t: "status ERROR", c: "bad" });
            rows.push({ t: toMs(sp.startTimeUnixNano), kind: kind, badge: kind === "event" ? "event" : "span",
                        name: sp.name, chips: chips, note: note, a: a });
          });
        });
      });
    }

    function logRows(body, rows) {
      (body.resourceLogs || []).forEach(function (rl) {
        (rl.scopeLogs || []).forEach(function (sl) {
          (sl.logRecords || []).forEach(function (lr) {
            var a = attrs(lr.attributes), chips = [], note = "", sym = null;
            var msg = String((lr.body && lr.body.stringValue) || "").replace(/^Uncaught\\s+/, "");
            var rawType = String(a["exception.type"] || "");
            var type = rawType;
            if (type && msg.indexOf(type) === 0) type = ""; // "TypeError: TypeError: …"
            var stack = String(a["exception.stacktrace"] || "");
            var frame = stack.split("\\n")[1] || stack.split("\\n")[0] || "";
            if (frame) chips.push({ t: cut(frame.trim(), 46) });
            if (a["page.route"]) chips.push({ t: "route " + a["page.route"] });
            if (a["session.id"]) chips.push({ t: "session " + cut(a["session.id"], 8) });
            if (/\\.min\\.js/.test(stack) || /\\.min\\.js/.test(String(a["code.filepath"] || ""))) {
              note = SYM_URL
                ? "Minified frame \\u2014 asking the symbolicator to resolve it\\u2026"
                : "Minified frame \\u2014 this static page has no symbolicator running. " +
                  "The GLASSPANE symbolicator resolves it to renderItems (src/cartlist.js:7:22) " +
                  "from the uploaded sourcemap; see the repo.";
              // Only ask when there is a stack to ask about.
              if (SYM_URL && stack) sym = { service: SYM_SVC, release: SYM_REL, type: rawType, stack: stack };
            }
            rows.push({ t: toMs(lr.timeUnixNano), kind: "error",
                        badge: (lr.severityText || "log").toLowerCase(),
                        name: (type ? type + ": " : "") + msg,
                        chips: chips, note: note, sym: sym, a: a });
          });
        });
      });
    }

    function metricRows(body, rows) {
      (body.resourceMetrics || []).forEach(function (rm) {
        (rm.scopeMetrics || []).forEach(function (sm) {
          (sm.metrics || []).forEach(function (mt) {
            var vital = mt.name.indexOf("browser.web_vitals.") === 0;
            var pts = (mt.histogram && mt.histogram.dataPoints)
                   || (mt.sum && mt.sum.dataPoints) || [];
            pts.forEach(function (p) {
              var a = attrs(p.attributes), chips = [];
              var value = p.sum !== undefined ? p.sum : p.asDouble;
              var rating = a["web_vital.rating"];
              chips.push({ t: num(value) + (mt.unit === "ms" ? "ms" : ""),
                           c: vital ? (rating === "good" ? "good" : rating === "poor" ? "bad" : "warn") : "" });
              if (rating) chips.push({ t: rating,
                                       c: rating === "good" ? "good" : rating === "poor" ? "bad" : "warn" });
              if (a["device.type"]) chips.push({ t: a["device.type"] });
              if (a["page.route"]) chips.push({ t: "route " + a["page.route"] });
              rows.push({ t: toMs(p.timeUnixNano), kind: vital ? "vital" : "metric",
                          badge: vital ? "vital" : "metric",
                          name: vital ? mt.name.split(".").pop().toUpperCase() : mt.name,
                          chips: chips, note: "", a: a });
            });
          });
        });
      });
    }

    /* ---- rendering ---- */
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    }
    function render(row) {
      var wrap = el("div", "gp-tp-row");
      var l1 = el("div", "gp-tp-l1");
      l1.appendChild(el("span", "gp-tp-time", clock(row.t)));
      l1.appendChild(el("span", "gp-tp-badge gp-tp-c-" + row.kind, row.badge));
      l1.appendChild(el("span", "gp-tp-name", row.name));
      wrap.appendChild(l1);
      if (row.chips.length) {
        var cs = el("div", "gp-tp-chips");
        row.chips.forEach(function (c) { cs.appendChild(el("span", c.c || "", c.t)); });
        wrap.appendChild(cs);
      }
      if (row.note) {
        var noteEl = el("p", "gp-tp-note", row.note);
        wrap.appendChild(noteEl);
        if (row.sym) symbolicate(row.sym, noteEl);
      }
      return wrap;
    }

    /* Ask the symbolicator to resolve a minified stack and, only if it answers
       with a resolved frame, replace the note with that frame.

       Every failure path deliberately leaves the existing note alone: no
       symbolicator, a network error, a 429, a 200 with resolved:false — the
       page then still says it cannot resolve the frame, which is true. The
       frame shown is only ever one the service returned.

       Uses the pre-SDK fetch so the lookup is not itself instrumented, and
       renders through textContent, never innerHTML. */
    function symbolicate(req, noteEl) {
      var doFetch = stream.rawFetch || (typeof fetch === "function" ? fetch : null);
      if (!doFetch) return;
      var ctrl = null, timer = null;
      try { ctrl = new AbortController(); } catch (e) { /* older browsers: no timeout */ }
      var opts = { method: "POST", headers: { "Content-Type": "application/json" },
                   body: JSON.stringify(req) };
      if (ctrl) {
        opts.signal = ctrl.signal;
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 6000);
      }
      doFetch(SYM_URL, opts).then(function (r) {
        if (!r.ok) throw new Error("symbolicator " + r.status);
        return r.json();
      }).then(function (d) {
        if (timer) clearTimeout(timer);
        if (!d || !d.resolved || !d.topFrame) {
          noteEl.textContent = "Minified frame \\u2014 the symbolicator has no sourcemap for this " +
                               "build, so the frame stays minified.";
          return;
        }
        noteEl.textContent = "Symbolicated live \\u2014 " +
          String(d.topFrame).replace(/^at\\s+/, "") +
          " \\u00b7 resolved by the GLASSPANE symbolicator from this build's sourcemap.";
        noteEl.className = "gp-tp-note gp-tp-note-live";
      }).catch(function () {
        if (timer) clearTimeout(timer);
        noteEl.textContent = "Minified frame \\u2014 the symbolicator did not answer, so the frame " +
                             "stays minified. Running it resolves this to " +
                             "renderItems (src/cartlist.js:7:22) from the uploaded sourcemap.";
      });
    }
    function markSteps(row) {
      var done = null;
      if (row.name === "cart.add") done = "cart";
      else if (row.name === "HTTP POST" || row.name === "checkout.complete") done = "checkout";
      else if (row.kind === "error") done = "error";
      else if (row.a && row.a["interaction.rage_click"]) done = "rage";
      if (!done || !stepEls[done] || stepEls[done].classList.contains("done")) return;
      stepEls[done].classList.add("done");
      var n = document.querySelectorAll("#gp-tp-steps li.done").length;
      tryN.textContent = n + "/4";
      if (n === 4) {
        tryBox.classList.add("done");
        // the loop is finished — hand the height back to the stream
        setTimeout(function () { setTry(false); }, 1200);
      }
    }
    function trim() {
      while (list.children.length > MAX_ROWS) list.removeChild(list.firstChild);
    }

    function onBatch(batch) {
      var rows = [];
      try {
        if (batch.path === "/v1/traces") spanRows(batch.body, rows);
        else if (batch.path === "/v1/logs") logRows(batch.body, rows);
        else if (batch.path === "/v1/metrics") metricRows(batch.body, rows);
      } catch (e) { return; }
      if (!rows.length) return;
      if (empty && empty.parentNode) { empty.parentNode.removeChild(empty); empty = null; }
      rows.sort(function (x, y) { return x.t - y.t; });
      var near = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
      list.appendChild(el("div", "gp-tp-flush",
        (batch.beacon ? "beacon " : "flush ") + batch.path + " \\u00b7 " +
        batch.count + (batch.count === 1 ? " event" : " events")));
      rows.forEach(function (r) { list.appendChild(render(r)); markSteps(r); });
      trim();
      total += rows.length;
      countEl.textContent = total;
      toggleN.textContent = total;
      if (heroN) heroN.textContent = total;
      if (near || !opened) list.scrollTop = list.scrollHeight;
      if (!opened && !userClosed) setOpen(true);       // first events open the drawer
      else if (!opened) toggle.classList.add("pulse"); // reopened by choice, so just pulse
    }

    stream.sink = onBatch;
    stream.pending.splice(0).forEach(onBatch);
  })();
  </script>
`;

/* The rail's tick. Deliberately a wrapper around the drawer's already-installed
   sink rather than an edit inside it: the readout's code stays exactly what it
   was, and the rail simply observes the same batches it does. One 1px line
   sweeps the rail's bottom hairline per flush — the only motion in the skin. */
const GP_TICK_JS = `  <script>
  /* GLASSPANE rail tick — GENERATED by apps/demo-webshop/build.js. */
  (function () {
    var stream = window.__gpStream, tick = document.getElementById("gp-tick");
    if (!stream || !tick || typeof stream.sink !== "function") return;
    var inner = stream.sink, t = null;
    stream.sink = function (batch) {
      inner(batch);
      tick.classList.remove("on");
      void tick.offsetWidth;            // restart the animation on a rapid second flush
      tick.classList.add("on");
      clearTimeout(t);
      t = setTimeout(function () { tick.classList.remove("on"); }, 700);
    };
  })();
  </script>
`;

/* ---------------------------------------------------------------------------
 * "What is this?" — the 60-second tour (static export only).
 *
 * Same mechanics as ARGUS's, because it is the same family: a transparent scrim
 * that swallows clicks, a single spotlight box whose 9999px shadow IS the
 * dimming, a dialog card, Next/Back/Esc/arrows, focus trapped, ?tour=1 as a deep
 * link, bottom sheet under 760px, spotlight dropped for a ring on narrow screens,
 * no transition under prefers-reduced-motion.
 *
 * The copy is the honest one. Every claim below is either a number this repo
 * gates on (9.89 kB gzipped, 15 kB limit, 92 offline tests, 3 engines) or a
 * mechanism a visitor can check in DevTools within the minute. Step 4 tracks
 * SYMBOLICATOR_URL: with one wired it describes the live resolution the visitor
 * is about to watch; without one it names the thing this static page CANNOT do,
 * for the same reason the drawer's own footer does. It never claims a running
 * symbolicator that is not there.
 * ------------------------------------------------------------------------- */
const GP_TOUR_CSS = `
    /* ---------- GLASSPANE tour (static export only) ---------- */
    .gp-tour-root { position: fixed; inset: 0; z-index: 90;
                    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
    .gp-tour-root[hidden] { display: none !important; }
    .gp-tour-scrim { position: absolute; inset: 0; background: transparent; }
    .gp-tour-spot { position: fixed; border-radius: 0; pointer-events: none;
                    border: 1px solid var(--gp-data);
                    box-shadow: 0 0 0 9999px rgba(8,9,12,.68);
                    transition: top .22s ease, left .22s ease, width .22s ease, height .22s ease; }
    .gp-tour-spot.is-blank { border-color: transparent; }
    :root[data-gp-theme="light"] .gp-tour-spot { box-shadow: 0 0 0 9999px rgba(30,32,38,.55); }
    .gp-tour-card { position: fixed; width: 352px; max-width: calc(100vw - 32px);
                    background: var(--gp-glass); color: var(--gp-ink);
                    -webkit-backdrop-filter: blur(26px) saturate(140%);
                    backdrop-filter: blur(26px) saturate(140%);
                    border: 1px solid var(--gp-rule); border-radius: 0;
                    padding: 15px 17px 14px; box-shadow: 0 20px 50px rgba(0,0,0,.34); }
    .gp-tour-head { display: flex; align-items: center; justify-content: space-between;
                    gap: 10px; margin-bottom: 11px; }
    .gp-tour-count { font-size: 9.5px; letter-spacing: .18em; text-transform: uppercase;
                     color: var(--gp-faint); font-variant-numeric: tabular-nums; }
    .gp-tour-x { background: transparent; border: 1px solid var(--gp-rule); border-radius: 0;
                 color: var(--gp-faint); cursor: pointer; font: inherit; font-size: 13px;
                 line-height: 1; width: 22px; height: 22px; padding: 0; }
    .gp-tour-x:hover { color: var(--gp-ink); border-color: var(--gp-data); }
    .gp-tour-h { margin: 0 0 9px; font-size: 10.5px; font-weight: 600; letter-spacing: .17em;
                 text-transform: uppercase; line-height: 1.5; color: var(--gp-ink); }
    /* Mono is the instrument's voice for labels and data; two paragraphs of it is
       just hard to read. The card sets prose in the page's sans and keeps mono
       for the technical tokens inside it, which is the only place it earns. */
    .gp-tour-body p { margin: 0 0 10px; font-size: 12.5px; line-height: 1.62;
                      color: var(--gp-dim); letter-spacing: 0; text-transform: none;
                      font-family: -apple-system, "Segoe UI", Inter, sans-serif; }
    .gp-tour-body p:last-child { margin-bottom: 0; }
    .gp-tour-body em { font-style: normal; font-weight: 600; color: var(--gp-ink); }
    .gp-tour-body code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
                         font-size: 11.5px; color: var(--gp-ink); overflow-wrap: anywhere; }
    .gp-tour-link a { color: var(--gp-data-lift); text-decoration: none;
                      font-family: -apple-system, "Segoe UI", Inter, sans-serif;
                      font-size: 12.5px; }
    .gp-tour-link a:hover { text-decoration: underline; text-underline-offset: 3px; }
    .gp-tour-nav { display: flex; align-items: center; justify-content: flex-end; gap: 8px;
                   margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--gp-rule); }
    .gp-tour-btn { font-family: inherit; font-size: 9.5px; font-weight: 600;
                   letter-spacing: .16em; text-transform: uppercase; cursor: pointer;
                   border-radius: 0; padding: 9px 14px; border: 1px solid var(--gp-rule);
                   background: transparent; color: var(--gp-dim); }
    .gp-tour-btn:hover { color: var(--gp-ink); border-color: var(--gp-data); }
    .gp-tour-btn[disabled] { opacity: .38; cursor: default; }
    .gp-tour-btn[disabled]:hover { color: var(--gp-dim); border-color: var(--gp-rule); }
    /* The one filled element in the whole GLASSPANE skin. It is filled because it
       is the only thing on screen asking to be pressed. */
    .gp-tour-next { background: var(--gp-data); border-color: var(--gp-data); color: #fff; }
    .gp-tour-next:hover { background: var(--gp-data); color: #fff;
                          border-color: var(--gp-data); filter: brightness(1.12); }
    .gp-tour-card :focus-visible { outline: 2px solid var(--gp-data-lift); outline-offset: 2px; }
    /* Narrow screens drop the cutout — a spotlight over a stacked, scrolling page
       lands badly — and the card becomes a bottom sheet. The subject keeps a ring. */
    .gp-tour-lit { outline: 2px solid var(--gp-data); outline-offset: 3px; }
    @media (max-width: 760px) {
      .gp-tour-spot { display: none; }
      .gp-tour-scrim { background: rgba(8,9,12,.5); }
      .gp-tour-card { left: 0; right: 0; bottom: 0; top: auto; width: auto; max-width: none;
                      border-radius: 0; border-bottom: none; padding: 15px 16px 17px;
                      max-height: 74vh; overflow-y: auto; }
    }
    @media (prefers-reduced-motion: reduce) { .gp-tour-spot { transition: none; } }
    /* Meridian's own mode badge is nowrap and only hides under 560px, so between
       561 and 900 it pushes the topbar into a sideways scroll (measured: 974px of
       content in a 760px viewport). The static export is the one place that badge
       is redundant — the rail says GLASSPANE is observing and the readout shows
       exactly where the telemetry goes — so it stands down at those widths. */
    @media (max-width: 900px) { .mode { display: none; } }
`;

/* The steps live in the DOM as escaped markup and are cloned into the card, so no
   copy is ever interpolated into a JavaScript string literal. */
const GP_TOUR_HTML = `  <!-- GLASSPANE tour — static-export delta (GENERATED by apps/demo-webshop/build.js). -->
  <div id="gp-tour-steps" hidden>
    <div class="gp-tour-step" data-target=".gp-rail" data-title="A 9.89 KB SDK, running on this page">
      <p>GLASSPANE is a browser SDK &mdash; <em>9.89 KB gzipped</em>, under a hard 15 KB build gate
         &mdash; that turns real user sessions into OpenTelemetry for SigNoz: Web Vitals, page
         loads, clicks, fetch spans that carry a W3C <code>traceparent</code> into your backend, and
         JavaScript errors with full stacks.</p>
      <p>The storefront below is Meridian, a fictional demo shop. The SDK is genuinely running on
         it right now &mdash; this page is not a mockup of the product, it is the product working.
         92 offline tests, verified on three browser engines, MIT-licensed.</p>
    </div>
    <div class="gp-tour-step" data-target="#gp-tp" data-open="1" data-title="The live telemetry readout">
      <p>Every row in this panel is decoded from an OTLP batch the SDK actually produced. The page
         wraps <code>console.log</code> before the SDK loads and renders the exporter's own payloads
         &mdash; same events, same order, same attributes. <em>These rows are the SDK's real
         batches; nothing here is staged.</em></p>
      <p>Open DevTools and you will see the identical batches, byte for byte. With an
         <code>endpoint</code> configured, they go to SigNoz instead of the console.</p>
    </div>
    <div class="gp-tour-step" data-target=".gp-tp-try" data-open="1" data-title="Try it — add something to the cart">
      <p>The fastest way to believe a telemetry SDK is to make it emit. Add any product to the
         cart and watch a <code>cart.add</code> event land in the readout with its item, session id
         and trace id attached.</p>
      <p>The four-step checklist here ticks itself off as each kind of signal arrives. The SDK
         buffers and flushes on a timer, so rows arrive in batches &mdash; exactly as they would
         be POSTed to a collector.</p>
    </div>
    <div class="gp-tour-step" data-target="#break" data-open="1" data-title="Break the cart">
      <p>This button throws a real <code>TypeError</code> inside minified code. The SDK catches it
         through <code>onerror</code> and the readout shows the resulting error log with its stack
         frame and severity.</p>
      ${SYMBOLICATOR_URL
        ? `<p>The raw frame reads <code>shop.min.js</code>. The drawer sends that stack to a running
         GLASSPANE symbolicator, which maps it back through the build's sourcemap &mdash; watch the
         note under the error row turn into <code>renderItems (src/cartlist.js:7:22)</code>.
         <em>That resolution is live, not a caption.</em></p>
      <p>The service is read-only: it holds this demo's own sourcemap and nothing else, and it
         accepts no uploads. If it is unreachable the note says exactly that instead of showing a
         frame nobody resolved.</p>`
        : `<p>The frame will read <code>shop.min.js</code>: this static page has no symbolicator running.
         In the full project a Go symbolicator resolves that frame to
         <code>renderItems (src/cartlist.js:7:22)</code> from an uploaded sourcemap and re-emits the
         log with readable frames as queryable telemetry. That step is honestly missing here.</p>`}
    </div>
    <div class="gp-tour-step" data-target="#dead-button" data-open="1" data-title="Rage-clicks, and where this goes"
         data-link="https://github.com/vinayaksonthalia/glasspane" data-link-text="Read the source on GitHub">
      <p>Click <em>Track my order</em> four times fast: the SDK reports one rage-click span plus
         the dead clicks around it &mdash; the frustration signal server-side traces cannot see.</p>
      <p>In real use these batches go over OTLP/HTTP to a self-hosted SigNoz, where the browser
         span roots the backend trace and the dashboard and alert JSON ship with the repo.
         Checkout on this page is a clearly-labelled 2.5 s simulation &mdash; this static export
         has no shop backend. Everything else you just watched was real.</p>
    </div>
  </div>
  <div class="gp-tour-root" id="gp-tour" hidden>
    <div class="gp-tour-scrim"></div>
    <div class="gp-tour-spot" id="gp-tour-spot" aria-hidden="true"></div>
    <div class="gp-tour-card" id="gp-tour-card" role="dialog" aria-modal="true" aria-labelledby="gp-tour-h">
      <div class="gp-tour-head">
        <span class="gp-tour-count" id="gp-tour-count"></span>
        <button class="gp-tour-x" id="gp-tour-close" type="button" aria-label="End the tour (Esc)">&#10005;</button>
      </div>
      <h2 class="gp-tour-h" id="gp-tour-h"></h2>
      <div class="gp-tour-body" id="gp-tour-body"></div>
      <div class="gp-tour-nav">
        <button class="gp-tour-btn" id="gp-tour-back" type="button">Back</button>
        <button class="gp-tour-btn gp-tour-next" id="gp-tour-next" type="button">Next</button>
      </div>
    </div>
  </div>
`;

const GP_TOUR_JS = `  <script>
  /* GLASSPANE tour — GENERATED by apps/demo-webshop/build.js. Family mechanics,
     shared with ARGUS: scrim + one-box spotlight + dialog card. */
  (function () {
    var steps = document.getElementById("gp-tour-steps");
    var root = document.getElementById("gp-tour");
    var startBtn = document.getElementById("gp-tour-start");
    if (!steps || !root) return;
    var items = [].slice.call(steps.querySelectorAll(".gp-tour-step"));
    if (!items.length) return;

    var spot = document.getElementById("gp-tour-spot");
    var card = document.getElementById("gp-tour-card");
    var heading = document.getElementById("gp-tour-h");
    var body = document.getElementById("gp-tour-body");
    var count = document.getElementById("gp-tour-count");
    var backBtn = document.getElementById("gp-tour-back");
    var nextBtn = document.getElementById("gp-tour-next");
    var closeBtn = document.getElementById("gp-tour-close");
    var drawerToggle = document.getElementById("gp-tp-toggle");
    var drawer = document.getElementById("gp-tp");
    var idx = 0, open = false, lit = null, opener = null;

    function narrow() { return window.matchMedia("(max-width: 760px)").matches; }
    function clearLit() { if (lit) { lit.classList.remove("gp-tour-lit"); lit = null; } }

    /* The tour talks about the readout, so the readout has to be on screen. It is
       opened the only way a visitor can open it — the drawer's own toggle. */
    function ensureDrawer() {
      if (!drawer || !drawerToggle) return;
      if (drawer.getAttribute("data-open") !== "1") drawerToggle.click();
    }

    function placeCard(rect) {
      if (narrow()) { card.style.top = ""; card.style.left = ""; return; }
      var m = 16, vw = window.innerWidth, vh = window.innerHeight;
      var cw = card.offsetWidth, ch = card.offsetHeight, top, left;
      if (!rect) {
        card.style.top = Math.max(m, (vh - ch) / 2) + "px";
        card.style.left = Math.max(m, (vw - cw) / 2) + "px";
        return;
      }
      if (rect.bottom + m + ch + m <= vh) { top = rect.bottom + m; left = rect.left; }
      else if (rect.top - m - ch >= m) { top = rect.top - m - ch; left = rect.left; }
      else if (rect.left - m - cw >= m) { top = rect.top; left = rect.left - m - cw; }
      else if (rect.right + m + cw + m <= vw) { top = rect.top; left = rect.right + m; }
      else {
        // Subject taller and wider than any gap: overlap the dimmed side, never
        // the thing being pointed at.
        top = (vh - ch) / 2;
        left = rect.left >= vw - rect.right ? m : vw - cw - m;
      }
      card.style.top = Math.min(Math.max(m, top), Math.max(m, vh - ch - m)) + "px";
      card.style.left = Math.min(Math.max(m, left), Math.max(m, vw - cw - m)) + "px";
    }

    function paint() {
      var step = items[idx], target = null;
      if (step.getAttribute("data-open") === "1") ensureDrawer();
      try { target = document.querySelector(step.getAttribute("data-target")); }
      catch (e) { target = null; }

      heading.textContent = step.getAttribute("data-title") || "";
      body.innerHTML = "";
      [].forEach.call(step.children, function (n) { body.appendChild(n.cloneNode(true)); });
      var url = step.getAttribute("data-link");
      if (url) {
        var p = document.createElement("p");
        p.className = "gp-tour-link";
        var a = document.createElement("a");
        a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.textContent = (step.getAttribute("data-link-text") || "Open") + " \\u2192";
        p.appendChild(a); body.appendChild(p);
      }
      count.textContent = (idx + 1) + " / " + items.length;
      backBtn.disabled = idx === 0;
      nextBtn.textContent = idx === items.length - 1 ? "Done" : "Next";

      clearLit();
      if (target && target.scrollIntoView) {
        target.scrollIntoView({ block: narrow() ? "start" : "center", inline: "nearest" });
      }
      requestAnimationFrame(function () {
        var rect = target ? target.getBoundingClientRect() : null;
        if (narrow() || !rect || !rect.width || !rect.height) {
          spot.className = "gp-tour-spot is-blank";
          spot.style.top = "-9999px"; spot.style.left = "-9999px";
          spot.style.width = "0px"; spot.style.height = "0px";
          if (narrow() && target) { target.classList.add("gp-tour-lit"); lit = target; }
          placeCard(null);
          return;
        }
        var p = 6;
        spot.className = "gp-tour-spot";
        spot.style.top = (rect.top - p) + "px";
        spot.style.left = (rect.left - p) + "px";
        spot.style.width = (rect.width + p * 2) + "px";
        spot.style.height = (rect.height + p * 2) + "px";
        placeCard({ top: rect.top - p, left: rect.left - p,
                    bottom: rect.bottom + p, right: rect.right + p });
      });
    }

    function go(delta) {
      var next = idx + delta;
      if (next < 0) return;
      if (next >= items.length) { stop(); return; }
      idx = next; paint(); nextBtn.focus();
    }
    function stop() {
      open = false; root.hidden = true; clearLit();
      window.removeEventListener("keydown", onKey, true);
      if (opener && opener.focus) opener.focus();
    }
    function onKey(e) {
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      else if (e.key === "Tab") {
        var f = [].filter.call(card.querySelectorAll("button:not([disabled]), a[href]"),
          function (n) { return n.offsetParent !== null; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    function start() {
      opener = document.activeElement;
      idx = 0; open = true; root.hidden = false;
      // window, not document: capture runs window-first, so the tour sees Escape
      // before the drawer's own document-capture handler and can stop it there.
      window.addEventListener("keydown", onKey, true);
      paint(); nextBtn.focus();
    }

    if (startBtn) startBtn.addEventListener("click", start);
    nextBtn.addEventListener("click", function () { go(1); });
    backBtn.addEventListener("click", function () { go(-1); });
    closeBtn.addEventListener("click", stop);
    window.addEventListener("resize", function () { if (open) paint(); });

    // Deep link: ?tour=1 walks a visitor straight into the walkthrough.
    if (/[?&]tour=1(&|$)/.test(location.search)) start();
  })();
  </script>
`;

/* The family bar: the same block, in the same order, with the same per-tool
   accents on all three published demo pages. Meridian's paper background is
   light, so each accent uses its darker variant here to clear WCAG AA — same
   hues as the dark siblings, not a different palette. */
const FAMILY_BAR_CSS = `
    /* Colophon, not a nav: hairline rule, instrument mono, the three names set as
       small caps on one line and the two honest sentences beneath in the same
       voice as the rail. It sits on Meridian's paper, so it keeps the darker
       accent variants and is deliberately NOT governed by the theme switch. */
    .family { max-width: 1120px; margin: 0 auto; padding: 18px 24px 34px;
              border-top: 1px solid var(--line);
              font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
    .fam-row { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin: 0; }
    .fam { font-size: 10px; font-weight: 600; letter-spacing: .22em; text-transform: uppercase;
           text-decoration: none; }
    a.fam:hover { text-decoration: underline; text-underline-offset: 4px; }
    .fam-argus { color: #6D3EE0; } .fam-glasspane { color: #2A63D8; } .fam-telelens { color: #0E7C6E; }
    [aria-current="page"].fam { border-bottom: 1px solid currentColor; padding-bottom: 2px; }
    .fam-sep { color: var(--line-strong); font-size: 10px; }
    .fam-tag { margin: 11px 0 0; font-size: 11px; line-height: 1.6; color: var(--muted);
               max-width: 76ch; }
    .fam-note { margin: 5px 0 0; font-size: 11px; line-height: 1.6; color: var(--soft);
                max-width: 76ch; }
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
    <p class="fam-note">Static export — the Live telemetry panel streams the SDK's real events; checkout is simulated (no shop backend behind this page).</p>
  </div>
`;

const SHIM = `  <!-- STATIC-EXPORT SHIM (no shop backend behind this page). Installed BEFORE the SDK so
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
        console.info("[static-demo] GET /api/products intercepted \\u2014 serving the 8-product catalogue from the static bundle (no shop backend behind this page).");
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

// 1. family colophon + the GLASSPANE chrome (tokens, rail, readout, tour) as CSS,
//    the theme switch in <head> so a returning visitor never sees a theme flash,
//    then the instrument rail above the shop chrome
must("    /* ---------- responsive ---------- */");
html = html.replace(
  "    /* ---------- responsive ---------- */",
  FAMILY_BAR_CSS + GP_TOKENS_CSS + GP_RAIL_CSS + GP_PANEL_CSS + GP_TOUR_CSS +
    "\n    /* ---------- responsive ---------- */",
);
must("  </style>\n</head>");
html = html.replace("  </style>\n</head>", "  </style>\n" + GP_THEME_JS + "</head>");
must('  <a class="skip" href="#products-anchor">Skip to the collection</a>\n');
html = html.replace(
  '  <a class="skip" href="#products-anchor">Skip to the collection</a>\n',
  '  <a class="skip" href="#products-anchor">Skip to the collection</a>\n' + GP_RAIL_HTML,
);
must("  </footer>\n");
html = html.replace("  </footer>\n", "  </footer>\n" + FAMILY_BAR_HTML);

// 2. honest static-export note in the demo card
must("      events. Every click you make is real telemetry.");
html = html.replace(
  "      events. Every click you make is real telemetry.",
  "      events. Every click you make is real telemetry — watch it arrive in the\n" +
    "      <b>Live telemetry</b> panel (bottom right), or open your DevTools console for the\n" +
    "      identical batches.\n" +
    "      <br /><b>Static export note:</b> this page runs with no backend, so <b>Checkout</b> plays a\n" +
    "      clearly-labelled <em>simulated</em> 2.5 s flow (the console logs the interception); everything\n" +
    "      else — the SDK, break-the-cart, rage-clicks, filters, promo codes — is the real thing.",
);

// 3. fetch shim + console-exporter tap before the SDK, and relative asset paths
must('  <script src="/glasspane.iife.js"></script>');
html = html.replace(
  '  <script src="/glasspane.iife.js"></script>',
  SHIM + GP_PANEL_TAP + '  <script src="glasspane.iife.js"></script>',
);
must('  <script src="/dist/shop.min.js"></script>');
html = html.replace('  <script src="/dist/shop.min.js"></script>', '  <script src="shop.min.js"></script>');

// 3b. the drawer itself, after the shop bundle so the DOM it reads already exists
must("  <script src=\"shop.min.js\"></script>\n</body>");
html = html.replace(
  "  <script src=\"shop.min.js\"></script>\n</body>",
  "  <script src=\"shop.min.js\"></script>\n" + GP_PANEL_HTML + GP_PANEL_JS + GP_TICK_JS +
    GP_TOUR_HTML + GP_TOUR_JS + "</body>",
);

// 3c. shorter batch window: the default 5 s is right for production and wrong for a
// visitor watching a panel. Still a real SDK batch — just flushed sooner.
must('      app: "meridian-web",');
html = html.replace(
  '      app: "meridian-web",',
  '      app: "meridian-web",\n' +
    "      // static-export delta: the live panel would otherwise sit idle for the 5 s default\n" +
    "      flushIntervalMs: 900,",
);

// 4. the mode badge has no ?otlp=1 story in the static export
must('      : "telemetry → console (add ?otlp=1 for SigNoz)";');
html = html.replace(
  '      : "telemetry → console (add ?otlp=1 for SigNoz)";',
  '      : "telemetry → console";',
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
/* ---------------------------------------------------------------------------
 * The symbolicator, as a same-origin serverless function (docs/api/).
 *
 * docs/ is the deployed unit, so the function that symbolicates for the page
 * ships beside the page. Its resolution code is COPIED from the real service
 * rather than reimplemented: the frames a visitor sees come from the same
 * stackparse.go and symbolicate.go that services/symbolicator runs, and the
 * only edit is the package clause. Drift is impossible by construction.
 *
 * The storage layer is not copied. The function defines its own read-only
 * Store over one embedded map (see api/index.go), so the deployed code has no
 * upload path at all — not a disabled one, an absent one.
 * ------------------------------------------------------------------------- */
const apiDir = resolve(docsDir, "api");
const symDir = resolve(docsDir, "symbolicate");
await mkdir(apiDir, { recursive: true });
await mkdir(symDir, { recursive: true });

// The shared code lives OUTSIDE api/: Vercel treats every .go file directly
// under api/ as its own function entrypoint and rejects any that does not
// export a handler.
const SHARED_GO = ["stackparse.go", "symbolicate.go"];
for (const file of SHARED_GO) {
  const src = await readFile(resolve(repoRoot, "services/symbolicator", file), "utf8");
  if (!/^package main$/m.test(src)) {
    throw new Error(`docs/symbolicate: ${file} no longer declares 'package main' — update the copy step`);
  }
  await writeFile(
    resolve(symDir, file),
    `// COPIED from services/symbolicator/${file} by apps/demo-webshop/build.js.\n` +
      "// Do not edit here — edit the service and rebuild.\n" +
      src.replace(/^package main$/m, "package symbolicate"),
  );
}
await copyFile(resolve(here, "symbolicate/store.go"), resolve(symDir, "store.go"));
// The filename IS the route: api/symbolicate.go is served at /api/symbolicate.
await copyFile(resolve(here, "api/symbolicate.go"), resolve(apiDir, "symbolicate.go"));
// The embedded map must be the one this build just produced.
await copyFile(resolve(here, "public/dist/shop.min.js.map"), resolve(symDir, "shop.min.js.map"));
// go.mod/go.sum at the deployment root: Vercel's Go runtime builds api/ from here.
await copyFile(resolve(here, "api/go.mod"), resolve(docsDir, "go.mod"));
await copyFile(resolve(here, "api/go.sum"), resolve(docsDir, "go.sum"));

console.log("  docs/ static export       index.html + shop.min.js(+.map) + glasspane.iife.js");
console.log("  docs/api/ symbolicator    symbolicate.go + shared resolution code + embedded map");
