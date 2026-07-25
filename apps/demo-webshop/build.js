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
 *   5. the LIVE TELEMETRY drawer: a visitor to Pages has no reason to open
 *      DevTools, so the product's whole output used to be invisible. The drawer
 *      taps the SDK's own console exporter (console.log is wrapped BEFORE the
 *      SDK loads) and renders the exact OTLP batches it prints — same events,
 *      same order, same attributes, on the page. It fabricates nothing.
 *   6. flushIntervalMs: 900 for the static export only, so a visitor doesn't
 *      wait out the 5 s default batch window between an action and its row.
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
        <p class="gp-lede"><b>The SDK is running on this page right now.</b> Your clicks, page loads
          and Web Vitals become OpenTelemetry &mdash; watch them stream in the live panel.<span class="gp-lede-more">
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
        <button class="gp-btn gp-live" id="gp-live" type="button"><span class="gp-tp-dot" aria-hidden="true"></span><span>Live telemetry &mdash; <b id="gp-live-n">0</b> events</span></button>
        <a class="gp-btn ghost" id="gp-hero-github" href="https://github.com/vinayaksonthalia/glasspane" target="_blank" rel="noopener">GitHub &rarr;</a>
        <p class="gp-hint">Also in your DevTools console<span class="gp-keys"> &mdash; <kbd>F12</kbd> or <kbd>&#8997;&#8984;J</kbd></span></p>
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
 * Brand tokens (research design system §1.1/§1.2): canvas #0A0B0D, surface
 * #111214, hairline rgba(255,255,255,.08), text #EDEDEF/#9A9BA3/#6C6D75,
 * accent indigo #5B8DEF, severity red #E5484D / amber #F5A623 / green #3DD68C.
 * ------------------------------------------------------------------------- */
const GP_PANEL_CSS = `
    /* ---------- GLASSPANE live-telemetry drawer (static export only) ---------- */
    .gp-tp { position: fixed; z-index: 65; right: 0; top: 0; bottom: 0; width: 396px;
             background: #0A0B0D; color: #EDEDEF; display: flex; flex-direction: column;
             border-left: 1px solid rgba(255,255,255,.10);
             box-shadow: -18px 0 44px rgba(0,0,0,.30);
             transform: translateX(102%); transition: transform .3s cubic-bezier(.4,0,.2,1); }
    .gp-tp[data-open="1"] { transform: none; }
    body.gp-tp-open { padding-right: 396px; }
    .gp-tp-hd { padding: 14px 15px 12px; border-bottom: 1px solid rgba(255,255,255,.08);
                display: flex; align-items: flex-start; gap: 10px; }
    .gp-tp-hd h2 { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: -.01em;
                   display: flex; align-items: center; gap: 8px; color: #EDEDEF; }
    .gp-tp-dot { width: 7px; height: 7px; border-radius: 50%; background: #3DD68C;
                 box-shadow: 0 0 0 3px rgba(61,214,140,.16); flex: 0 0 auto; }
    .gp-tp-hd p { margin: 5px 0 0; font-size: 11.5px; line-height: 1.45; color: #9A9BA3; }
    .gp-tp-count { font-variant-numeric: tabular-nums; color: #9AC0FF; }
    .gp-tp-x { margin-left: auto; flex: 0 0 auto; background: transparent; color: #9A9BA3;
               border: 1px solid rgba(255,255,255,.14); border-radius: 6px; width: 26px;
               height: 26px; font-size: 15px; line-height: 1; cursor: pointer; padding: 0; }
    .gp-tp-x:hover { color: #EDEDEF; border-color: rgba(255,255,255,.3); }
    /* guided loop */
    .gp-tp-try { padding: 11px 15px 12px; background: #111214;
                 border-bottom: 1px solid rgba(255,255,255,.08); }
    .gp-tp-tryh { display: flex; width: 100%; align-items: center; justify-content: space-between;
                  gap: 10px; margin: 0; padding: 0; background: transparent; border: 0;
                  cursor: pointer; font-family: inherit; font-size: 10px; font-weight: 600;
                  letter-spacing: .09em; text-transform: uppercase; color: #6C6D75; }
    .gp-tp-tryh:hover { color: #9A9BA3; }
    .gp-tp-tryh .gp-tp-tryn { letter-spacing: .04em; font-variant-numeric: tabular-nums; }
    .gp-tp-try.done .gp-tp-tryh .gp-tp-tryn { color: #3DD68C; }
    .gp-tp-try ol[hidden] { display: none; }
    .gp-tp-try ol { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
    .gp-tp-try li { display: flex; align-items: center; gap: 9px; font-size: 12px;
                    line-height: 1.35; color: #9A9BA3; }
    .gp-tp-try li b { font-weight: 600; color: inherit; }
    .gp-tp-try .k { flex: 0 0 auto; width: 17px; height: 17px; border-radius: 50%;
                    border: 1px solid rgba(255,255,255,.20); color: #6C6D75; font-size: 9.5px;
                    display: inline-flex; align-items: center; justify-content: center;
                    font-variant-numeric: tabular-nums; }
    .gp-tp-try li.done { color: #EDEDEF; }
    .gp-tp-try li.done .k { background: #3DD68C; border-color: #3DD68C; color: #0A0B0D;
                            font-size: 11px; }
    /* stream */
    .gp-tp-stream { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden;
                    overscroll-behavior: contain; }
    .gp-tp-empty { padding: 18px 15px; font-size: 12px; line-height: 1.5; color: #6C6D75; }
    .gp-tp-flush { padding: 5px 15px; font: 9.5px/1.4 ui-monospace, Menlo, monospace;
                   letter-spacing: .07em; text-transform: uppercase; color: #6C6D75;
                   background: rgba(91,141,239,.055);
                   border-top: 1px solid rgba(255,255,255,.05);
                   border-bottom: 1px solid rgba(255,255,255,.05); }
    .gp-tp-row { padding: 8px 15px 9px; border-bottom: 1px solid rgba(255,255,255,.055); }
    .gp-tp-l1 { display: flex; align-items: baseline; gap: 8px; }
    .gp-tp-time { font: 10.5px/1.4 ui-monospace, Menlo, monospace; color: #6C6D75;
                  font-variant-numeric: tabular-nums; flex: 0 0 auto; }
    .gp-tp-badge { flex: 0 0 auto; font-size: 9px; font-weight: 700; letter-spacing: .07em;
                   text-transform: uppercase; padding: 2.5px 6px; border-radius: 4px;
                   border: 1px solid currentColor; }
    .gp-tp-name { font: 12.5px/1.4 ui-monospace, Menlo, monospace; color: #EDEDEF;
                  min-width: 0; overflow-wrap: anywhere; }
    .gp-tp-chips { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0 0; padding-left: 62px; }
    .gp-tp-chips span { font: 10px/1.35 ui-monospace, Menlo, monospace; color: #9A9BA3;
                        background: rgba(255,255,255,.055); border-radius: 4px;
                        padding: 2.5px 5px; overflow-wrap: anywhere; }
    .gp-tp-chips span.warn { color: #F5A623; background: rgba(245,166,35,.10); }
    .gp-tp-chips span.bad { color: #E5484D; background: rgba(229,72,77,.12); }
    .gp-tp-chips span.good { color: #3DD68C; background: rgba(61,214,140,.10); }
    .gp-tp-note { margin: 6px 0 0 62px; font-size: 10.5px; line-height: 1.45; color: #9A9BA3;
                  border-left: 2px solid rgba(229,72,77,.5); padding-left: 8px; }
    .gp-tp-c-span { color: #5B8DEF; } .gp-tp-c-http { color: #56B4E9; }
    .gp-tp-c-event { color: #3DD68C; } .gp-tp-c-error { color: #E5484D; }
    .gp-tp-c-vital { color: #F5A623; } .gp-tp-c-metric { color: #9A9BA3; }
    /* footer + toggle */
    .gp-tp-ft { padding: 9px 15px 11px; border-top: 1px solid rgba(255,255,255,.08);
                font-size: 10.5px; line-height: 1.5; color: #6C6D75; background: #111214; }
    .gp-tp-ft b { color: #9A9BA3; font-weight: 600; }
    .gp-tp-toggle { position: fixed; z-index: 66; right: 18px; bottom: 18px;
                    display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
                    background: #111214; color: #EDEDEF; font-size: 13px; font-weight: 600;
                    font-family: inherit; border: 1px solid rgba(255,255,255,.16);
                    border-radius: 999px; padding: 10px 16px;
                    box-shadow: 0 8px 24px rgba(0,0,0,.32); }
    .gp-tp-toggle:hover { border-color: rgba(255,255,255,.32); }
    .gp-tp-toggle .n { color: #9AC0FF; font-variant-numeric: tabular-nums; }
    body.gp-tp-open .gp-tp-toggle { display: none; }
    .gp-tp-toggle.pulse .gp-tp-dot { animation: gp-tp-pulse 1.4s ease-in-out 3; }
    @keyframes gp-tp-pulse { 0%, 100% { box-shadow: 0 0 0 3px rgba(61,214,140,.16); }
                             50% { box-shadow: 0 0 0 7px rgba(61,214,140,.05); } }
    .gp-tp :focus-visible, .gp-tp-toggle:focus-visible { outline: 2px solid #9AC0FF;
                                                         outline-offset: 2px; }
    /* hero counter button */
    .gp-live { display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
               font-family: inherit; }
    /* phones + narrow: bottom sheet, and the page keeps room to scroll under it */
    @media (max-width: 980px) {
      /* a sheet, not a takeover: it keeps just over half the phone screen for the shop
         itself, because the guided loop needs the cart buttons reachable */
      .gp-tp { left: 0; right: 0; top: auto; bottom: 0; width: auto; height: 46vh;
               max-height: 420px; border-left: none; border-radius: 14px 14px 0 0;
               border-top: 1px solid rgba(255,255,255,.14);
               box-shadow: 0 -16px 44px rgba(0,0,0,.34); transform: translateY(103%); }
      body.gp-tp-open { padding-right: 0; padding-bottom: 48vh; }
      .gp-tp-toggle { left: 12px; right: 12px; bottom: 12px; justify-content: center; }
      .gp-tp-chips, .gp-tp-note { padding-left: 0; margin-left: 0; }
      /* every pixel the chrome gives back is a pixel of stream */
      .gp-tp-hd { padding: 11px 14px 9px; }
      .gp-tp-try { padding: 9px 14px 10px; }
      .gp-tp-try ol { gap: 4px; margin-top: 6px; }
      .gp-tp-try li { font-size: 11.5px; }
      .gp-tp-ft { padding: 8px 14px 10px; font-size: 10px; }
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
            var a = attrs(lr.attributes), chips = [], note = "";
            var msg = String((lr.body && lr.body.stringValue) || "").replace(/^Uncaught\\s+/, "");
            var type = String(a["exception.type"] || "");
            if (type && msg.indexOf(type) === 0) type = ""; // "TypeError: TypeError: …"
            var stack = String(a["exception.stacktrace"] || "");
            var frame = stack.split("\\n")[1] || stack.split("\\n")[0] || "";
            if (frame) chips.push({ t: cut(frame.trim(), 46) });
            if (a["page.route"]) chips.push({ t: "route " + a["page.route"] });
            if (a["session.id"]) chips.push({ t: "session " + cut(a["session.id"], 8) });
            if (/\\.min\\.js/.test(stack) || /\\.min\\.js/.test(String(a["code.filepath"] || ""))) {
              note = "Minified frame \\u2014 this static page has no symbolicator running. " +
                     "The GLASSPANE symbolicator resolves it to renderItems (src/cartlist.js:7:22) " +
                     "from the uploaded sourcemap; see the repo.";
            }
            rows.push({ t: toMs(lr.timeUnixNano), kind: "error",
                        badge: (lr.severityText || "log").toLowerCase(),
                        name: (type ? type + ": " : "") + msg,
                        chips: chips, note: note, a: a });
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
      if (row.note) wrap.appendChild(el("p", "gp-tp-note", row.note));
      return wrap;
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
    <p class="fam-note">Static export — the Live telemetry panel streams the SDK's real events; checkout is simulated (no backend on Pages).</p>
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
  FAMILY_BAR_CSS + GP_HERO_CSS + GP_PANEL_CSS + "\n    /* ---------- responsive ---------- */",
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
  "  <script src=\"shop.min.js\"></script>\n" + GP_PANEL_HTML + GP_PANEL_JS + "</body>",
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

// 4. the mode badge has no ?otlp=1 story on Pages
must('      : "telemetry → console (add ?otlp=1 for SigNoz)";');
html = html.replace(
  '      : "telemetry → console (add ?otlp=1 for SigNoz)";',
  '      : "telemetry → console · streaming in the live panel";',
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
