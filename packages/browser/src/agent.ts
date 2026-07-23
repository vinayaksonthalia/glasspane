/** The runtime core: applies gates (consent, DNT, kill switch, sampling, caps),
 * stamps session identity onto every signal, and enforces cardinality discipline. */

import { resolveConfig, type GlasspaneConfig, type ResolvedConfig } from "./config";
import type { Attrs, LogEvent, SpanEvent } from "./otlp";
import { dntEnabled, scrubAttributes } from "./privacy";
import { connectionType, deviceType, templateRoute } from "./route";
import { SessionManager } from "./session";
import { RateLimiter, Transport } from "./transport";

/** Attribute keys FORBIDDEN on ANY metric data point (NFR-4): a single leaked session id
 * onto a metric label — histogram OR counter — is a cardinality explosion in ClickHouse
 * (one time series per session). The original spec wording allowed session ids "on
 * counters only"; a TELELENS live scan of a real instance caught the consequence
 * (`browser.sessions.count` at one series per session, finding F-024), so the guard now
 * covers every instrument. Session-scoped ids belong on spans and logs; unique-session
 * counts come from `count_distinct(session.id)` over spans. */
const HIGH_CARD_KEYS = ["session.id", "user.pseudo_id", "page.url", "url.full"];

export class Agent {
  readonly cfg: ResolvedConfig;
  readonly session: SessionManager;
  readonly transport: Transport;
  private limiter: RateLimiter;
  private consent = true;
  private disabled = false;
  currentRoute: string;
  /** active feature flags (Glasspane.setFlags) — stamped on spans/logs for flag-scoped debugging */
  flags: string[] = [];

  constructor(userCfg: GlasspaneConfig) {
    this.cfg = resolveConfig(userCfg);
    this.session = new SessionManager(this.cfg.sampleRate);
    this.limiter = new RateLimiter(this.cfg.maxEventsPerMinute);
    this.currentRoute = this.route(typeof location !== "undefined" ? location.pathname : "/");
    this.transport = new Transport(
      {
        endpoint: this.cfg.endpoint,
        logsEndpoint: this.cfg.logsEndpoint,
        exporter: this.cfg.exporter,
        headers: this.cfg.headers,
        flushIntervalMs: this.cfg.flushIntervalMs,
        maxBatchSize: this.cfg.maxBatchSize,
        maxQueueEvents: this.cfg.maxQueueEvents,
        debug: this.cfg.debug,
      },
      this.resourceAttrs(),
    );
    if (this.cfg.respectDoNotTrack && typeof navigator !== "undefined" && dntEnabled()) {
      this.disabled = true;
    }
  }

  private resourceAttrs(): Attrs {
    const a: Attrs = {
      "service.name": this.cfg.app,
      "service.version": this.cfg.release,
      "telemetry.sdk.name": "glasspane",
      "telemetry.sdk.language": "webjs",
      "telemetry.sdk.version": "0.1.0",
    };
    try {
      a["browser.language"] = navigator.language || "unknown";
      a["browser.mobile"] = deviceType() === "mobile";
      a["user_agent.original"] = navigator.userAgent || "";
    } catch {
      /* non-browser env */
    }
    return a;
  }

  route(path: string): string {
    return templateRoute(path, this.cfg.routePatterns);
  }

  setConsent(v: boolean): void {
    this.consent = v;
  }

  get active(): boolean {
    return this.consent && !this.disabled && this.session.sampled;
  }

  /** One gate for every event (NFR-6 caps + all privacy gates). */
  private admit(): boolean {
    if (!this.active) return false;
    if (!this.limiter.allow()) return false;
    if (!this.session.recordEvent(this.cfg.maxEventsPerSession)) return false;
    return true;
  }

  /** session identity + route context stamped on spans and logs (high-card OK there). */
  baseAttrs(): Attrs {
    const a: Attrs = {
      "session.id": this.session.id,
      "user.pseudo_id": this.session.pseudoId,
      "page.route": this.currentRoute,
    };
    if (this.flags.length) a["feature_flags"] = JSON.stringify(this.flags);
    return a;
  }

  /** fixed low-cardinality label set for metrics (NFR-4). */
  metricAttrs(): Attrs {
    return {
      "page.route": this.currentRoute,
      "device.type": deviceType(),
      "connection.type": connectionType(),
    };
  }

  emitSpan(s: Omit<SpanEvent, "attrs"> & { attrs?: Attrs }): void {
    if (!this.admit()) return;
    this.transport.addSpan({
      ...s,
      attrs: scrubAttributes({ ...this.baseAttrs(), ...s.attrs }, this.cfg.scrubAllowlist),
    });
  }

  emitLog(l: Omit<LogEvent, "attrs"> & { attrs?: Attrs }): void {
    if (!this.admit()) return;
    this.transport.addLog({
      ...l,
      body: l.body, // body is scrubbed by callers that build it from user-adjacent text
      attrs: scrubAttributes({ ...this.baseAttrs(), ...l.attrs }, this.cfg.scrubAllowlist),
    });
  }

  /** The hard cardinality guard (NFR-4), applied to EVERY metric instrument:
   * throws in debug, silently strips in prod. */
  private guardMetricAttrs(kind: string, name: string, attrs: Attrs): void {
    for (const k of HIGH_CARD_KEYS) {
      if (k in attrs) {
        if (this.cfg.debug) {
          throw new Error(`[glasspane] cardinality guard: "${k}" is not allowed on ${kind} "${name}"`);
        }
        delete attrs[k];
      }
    }
  }

  /** Histograms: fixed labels only (NFR-4). */
  emitHistogram(name: string, unit: string, value: number, attrs: Attrs, bounds?: number[]): void {
    this.guardMetricAttrs("histogram", name, attrs);
    if (!this.admit()) return;
    this.transport.addMetric({ type: "histogram", name, unit, value, attrs, timeMs: Date.now(), bounds });
  }

  /** Counters: fixed labels only too — session-scoped ids are one-series-per-session
   * on ANY instrument (found live by TELELENS as F-024; see HIGH_CARD_KEYS). */
  emitCounter(name: string, unit: string, value: number, attrs: Attrs): void {
    this.guardMetricAttrs("counter", name, attrs);
    if (!this.admit()) return;
    this.transport.addMetric({ type: "counter", name, unit, value, attrs, timeMs: Date.now() });
  }

  flush(): void {
    this.transport.flush();
  }

  shutdown(): void {
    this.transport.flushBeacon();
    this.transport.stop();
  }
}
