/** @glasspane/browser — RUM for SigNoz. One script tag from finger to database.
 *
 *   <script src=".../glasspane.iife.js" data-endpoint="http://localhost:4318"
 *           data-app="webshop" data-release="1.4.2"></script>
 * or
 *   import { Glasspane } from "@glasspane/browser";
 *   Glasspane.init({ endpoint: "http://localhost:4318", app: "webshop" });
 */

import { Agent } from "./agent";
import { configFromScript, killSwitchActive, type GlasspaneConfig } from "./config";
import { initErrors } from "./errors";
import { instrumentFetch, instrumentXhr } from "./fetchxhr";
import { newSpanId, newTraceId } from "./ids";
import { scrubUrl } from "./privacy";
import { initInteractionTracing } from "./interaction";
import { initClickSignals } from "./rage";
import { initSpaRoutes } from "./spa";
import { initVitals } from "./vitals";

export type { GlasspaneConfig } from "./config";

let agent: Agent | null = null;

function emitPageLoadSpan(a: Agent): void {
  const emit = () => {
    let start = Date.now();
    let end = Date.now();
    const attrs: Record<string, string | number | boolean> = {
      "page.url": scrubUrl(location.href),
      "page.referrer": document.referrer ? scrubUrl(document.referrer) : "",
    };
    try {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (nav) {
        start = performance.timeOrigin + nav.startTime;
        end = performance.timeOrigin + (nav.loadEventEnd || nav.duration || 0);
        attrs["page.load.dom_interactive_ms"] = Math.round(nav.domInteractive);
        attrs["page.load.transfer_size"] = nav.transferSize || 0;
      }
    } catch {
      /* timing API unavailable */
    }
    if (end <= start) end = start + 1;
    a.emitSpan({
      traceId: newTraceId(),
      spanId: newSpanId(),
      name: "page.load",
      kind: 1,
      startMs: start,
      endMs: end,
      attrs,
    });
  };
  if (document.readyState === "complete") setTimeout(emit, 0);
  else addEventListener("load", () => setTimeout(emit, 0));
}

function init(cfg: GlasspaneConfig = {}): Agent | null {
  if (agent) return agent; // idempotent
  if (typeof location !== "undefined" && killSwitchActive(location.search)) return null;

  const a = new Agent(cfg);
  agent = a;

  initErrors(a);
  if (a.cfg.trackClicks) initInteractionTracing(a); // BEFORE fetch patch: clicks root fetch traces
  instrumentFetch(a);
  instrumentXhr(a);
  initVitals(a); // registers web-vitals' own pagehide handlers…
  if (a.cfg.trackRoutes) initSpaRoutes(a);
  if (a.cfg.trackClicks) initClickSignals(a);
  emitPageLoadSpan(a);

  // One session-start counter per new session, LOW-CARDINALITY labels only:
  // session.id as a metric label meant one time series per session (TELELENS
  // live-scan finding F-024). Session VOLUME comes from this counter;
  // session UNIQUENESS comes from count_distinct(session.id) over spans,
  // where the id already lives (NFR-4).
  if (a.session.isNew) {
    a.emitCounter("browser.sessions.count", "1", 1, a.metricAttrs());
  }

  a.transport.start();
  a.transport.installUnloadFlush(); // …so this runs after them and beacons their metrics

  if (a.cfg.debug) console.log("[glasspane] initialized", { session: a.session.id, route: a.currentRoute });
  return a;
}

export const Glasspane = {
  init,
  /** Consent hook (NFR-3): Glasspane.setConsent(false) halts all emission. */
  setConsent(v: boolean): void {
    agent?.setConsent(v);
  },
  /** Feature-flag context: Glasspane.setFlags(["new-checkout","express-pay"]) — the active
   * flag set is stamped on every span/log (`feature_flags`), enabling flag-scoped error
   * debugging in SigNoz (e.g. errors only when two flags are BOTH on). */
  setFlags(flags: string[]): void {
    if (agent) agent.flags = flags.filter((f) => typeof f === "string").slice(0, 32);
  },
  /** Custom product event → zero-duration internal span, session-stamped and
   * PII-scrubbed like every other signal. Attribute values only — never put raw
   * user input in here (the scrubber will redact email/token shapes anyway).
   *   Glasspane.track("promo.apply", { "promo.valid": true })
   */
  track(name: string, attrs: Record<string, string | number | boolean> = {}): void {
    if (!agent || typeof name !== "string" || !name) return;
    const now = Date.now();
    agent.emitSpan({
      traceId: newTraceId(),
      spanId: newSpanId(),
      name: name.slice(0, 64),
      kind: 1,
      startMs: now,
      endMs: now,
      attrs: { "event.custom": true, ...attrs },
    });
  },
  flush(): void {
    agent?.flush();
  },
  shutdown(): void {
    agent?.shutdown();
    agent = null;
  },
  /** current session id (for deep-linking into the timeline viewer) */
  get sessionId(): string | undefined {
    return agent?.session.id;
  },
};

// ---- zero-build auto-init from <script data-*> attributes (FR-1) ----
declare const __GLASSPANE_TEST__: boolean | undefined;
if (typeof document !== "undefined" && typeof __GLASSPANE_TEST__ === "undefined") {
  const el =
    document.currentScript ||
    document.querySelector("script[data-endpoint][data-app],script[data-glasspane]");
  if (el && (el.getAttribute("data-endpoint") || el.getAttribute("data-exporter"))) {
    init(configFromScript(el));
  }
}

export default Glasspane;
