/** Public configuration for Glasspane.init(). Every option has a safe default. */
export interface GlasspaneConfig {
  /** OTLP/HTTP base endpoint, e.g. "http://localhost:4318". Omit (or exporter:"console") for console fallback. */
  endpoint?: string;
  /** Optional separate OTLP base for LOG posts only — point it at the GLASSPANE
   * symbolicator (e.g. "http://localhost:4319") so error logs are symbolicated
   * in-flight before landing in SigNoz. Traces/metrics still go to `endpoint`. */
  logsEndpoint?: string;
  /** Logical app name → OTel resource `service.name`. Default "web-app". */
  app?: string;
  /** Release/version → OTel resource `service.version` (sourcemap matching key). */
  release?: string;
  /** "otlp" (default when endpoint set) or "console" (pretty-prints batches; offline demo mode). */
  exporter?: "otlp" | "console";
  /** 0..1 head sampling of whole sessions. Default 1.0 (demo); production guidance in README. */
  sampleRate?: number;
  /** Origins (string prefixes or RegExp) that receive the W3C `traceparent` header. Default: same-origin only. */
  propagateTraceHeaderCorsUrls?: (string | RegExp)[];
  /** Extra route templating rules applied before the built-ins. [pattern, replacement segment] */
  routePatterns?: [RegExp, string][];
  /** Attribute keys exempted from PII scrubbing (allowlist model, NFR-3). */
  scrubAllowlist?: string[];
  /** Honor navigator.doNotTrack. Default true. */
  respectDoNotTrack?: boolean;
  /** Hard event cap per minute per session (NFR-6). Default 1000. */
  maxEventsPerMinute?: number;
  /** Total per-session event ceiling (NFR-6). Default 5000. */
  maxEventsPerSession?: number;
  /** Flush interval ms. Default 5000. */
  flushIntervalMs?: number;
  /** Max events per batch before an early flush. Default 30. */
  maxBatchSize?: number;
  /** Bounded outgoing queue (drop-oldest past cap, NFR-5). Default 1000 events. */
  maxQueueEvents?: number;
  /** Extra headers on OTLP posts (e.g. signoz-ingestion-key). */
  headers?: Record<string, string>;
  /** Verbose console diagnostics + throwing cardinality guard. Default false. */
  debug?: boolean;
  /** Enable SPA route-change spans (History API hooks). Default true. */
  trackRoutes?: boolean;
  /** Enable rage/dead click detection. Default true. */
  trackClicks?: boolean;
}

export interface ResolvedConfig extends Required<Omit<GlasspaneConfig, "endpoint" | "logsEndpoint" | "release" | "routePatterns" | "propagateTraceHeaderCorsUrls" | "headers">> {
  endpoint: string | null;
  logsEndpoint: string | null;
  release: string;
  routePatterns: [RegExp, string][];
  propagateTraceHeaderCorsUrls: (string | RegExp)[];
  headers: Record<string, string>;
}

export function resolveConfig(c: GlasspaneConfig): ResolvedConfig {
  const endpoint = c.endpoint ? c.endpoint.replace(/\/+$/, "") : null;
  return {
    endpoint,
    logsEndpoint: c.logsEndpoint ? c.logsEndpoint.replace(/\/+$/, "") : null,
    app: c.app || "web-app",
    release: c.release || "unversioned",
    exporter: c.exporter || (endpoint ? "otlp" : "console"),
    sampleRate: clamp(c.sampleRate ?? 1, 0, 1),
    propagateTraceHeaderCorsUrls: c.propagateTraceHeaderCorsUrls || [],
    routePatterns: c.routePatterns || [],
    scrubAllowlist: c.scrubAllowlist || [],
    respectDoNotTrack: c.respectDoNotTrack ?? true,
    maxEventsPerMinute: c.maxEventsPerMinute ?? 1000,
    maxEventsPerSession: c.maxEventsPerSession ?? 5000,
    flushIntervalMs: c.flushIntervalMs ?? 5000,
    maxBatchSize: c.maxBatchSize ?? 30,
    maxQueueEvents: c.maxQueueEvents ?? 1000,
    headers: c.headers || {},
    debug: c.debug ?? false,
    trackRoutes: c.trackRoutes ?? true,
    trackClicks: c.trackClicks ?? true,
  };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** `?glasspane=off` kill switch (NFR-6). */
export function killSwitchActive(search: string): boolean {
  return /[?&]glasspane=off(&|$)/.test(search);
}

/** Read config from a <script data-*> tag (FR-1 zero-build path). */
export function configFromScript(el: Element): GlasspaneConfig {
  const d = (n: string) => el.getAttribute("data-" + n) || undefined;
  const num = (n: string) => {
    const v = d(n);
    return v === undefined ? undefined : Number(v);
  };
  const propagate = d("propagate");
  return {
    endpoint: d("endpoint"),
    logsEndpoint: d("logs-endpoint"),
    app: d("app"),
    release: d("release"),
    exporter: d("exporter") as GlasspaneConfig["exporter"],
    sampleRate: num("sample-rate"),
    propagateTraceHeaderCorsUrls: propagate ? propagate.split(",").map((s) => s.trim()) : undefined,
    debug: d("debug") === "true" ? true : undefined,
  };
}
