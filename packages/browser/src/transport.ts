/** Batching transport: bounded queues (drop-oldest, NFR-5), deferred encoding
 * (requestIdleCallback, NFR-2), sendBeacon on pagehide, capped exponential retry,
 * console-exporter fallback so everything works with zero infra. */

import {
  encodeLogs,
  encodeMetrics,
  encodeTraces,
  type Attrs,
  type LogEvent,
  type MetricEvent,
  type SpanEvent,
} from "./otlp";

export interface TransportOptions {
  endpoint: string | null; // OTLP base; null → console
  logsEndpoint: string | null; // optional separate OTLP base for /v1/logs (symbolicator routing)
  exporter: "otlp" | "console";
  headers: Record<string, string>;
  flushIntervalMs: number;
  maxBatchSize: number;
  maxQueueEvents: number;
  debug: boolean;
}

type FetchLike = typeof fetch;

const idle: (cb: () => void) => void =
  typeof requestIdleCallback === "function"
    ? (cb) => requestIdleCallback(() => cb(), { timeout: 1000 })
    : (cb) => setTimeout(cb, 0);

/** sendBeacon (and keepalive fetch) reject bodies over ~64 KB — stay under it. */
const BEACON_CHUNK_BYTES = 60_000;

/** "1 event" / "2 events" — pluralize the console-exporter counts. */
const evts = (n: number): string => `${n} event${n === 1 ? "" : "s"}`;

/** Split events into chunks whose encoded JSON stays under `limit` bytes.
 * Binary split; a single oversized event is still emitted (better to try). */
export function chunkBySize<T>(events: T[], encode: (evs: T[]) => unknown, limit: number): T[][] {
  if (!events.length) return [];
  if (events.length === 1 || JSON.stringify(encode(events)).length <= limit) return [events];
  const mid = Math.ceil(events.length / 2);
  return [
    ...chunkBySize(events.slice(0, mid), encode, limit),
    ...chunkBySize(events.slice(mid), encode, limit),
  ];
}

export class Transport {
  private spans: SpanEvent[] = [];
  private logs: LogEvent[] = [];
  private metrics: MetricEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private retryDelay = 0;
  private warnedUnreachable = false;
  /** stats for honesty/debugging */
  dropped = 0;
  sent = 0;

  constructor(
    private opts: TransportOptions,
    private resAttrs: Attrs,
    private fetchImpl: FetchLike = typeof fetch !== "undefined" ? fetch.bind(globalThis) : (undefined as never),
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), this.opts.flushIntervalMs);
  }

  /** Register unload flushing. Called LAST in init so web-vitals' own pagehide
   * callbacks (registered earlier) run first and their metrics make the beacon. */
  installUnloadFlush(): void {
    const onHide = () => {
      if (document.visibilityState === "hidden") this.flushBeacon();
    };
    document.addEventListener("visibilitychange", onHide);
    addEventListener("pagehide", () => this.flushBeacon());
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private total(): number {
    return this.spans.length + this.logs.length + this.metrics.length;
  }

  private bound(): void {
    // drop-oldest across the biggest queue until under cap — never grow unbounded (NFR-5)
    while (this.total() > this.opts.maxQueueEvents) {
      const biggest = [this.spans, this.logs, this.metrics].sort((a, b) => b.length - a.length)[0];
      biggest.shift();
      this.dropped++;
    }
  }

  addSpan(s: SpanEvent): void {
    this.spans.push(s);
    this.afterAdd();
  }
  addLog(l: LogEvent): void {
    this.logs.push(l);
    this.afterAdd();
  }
  addMetric(m: MetricEvent): void {
    this.metrics.push(m);
    this.afterAdd();
  }

  private afterAdd(): void {
    this.bound();
    if (this.total() >= this.opts.maxBatchSize) idle(() => this.flush());
  }

  /** Drain queues → per-signal OTLP payloads. */
  private drain(): { path: string; body: unknown; count: number }[] {
    const out: { path: string; body: unknown; count: number }[] = [];
    if (this.spans.length) {
      out.push({ path: "/v1/traces", body: encodeTraces(this.resAttrs, this.spans), count: this.spans.length });
      this.spans = [];
    }
    if (this.logs.length) {
      out.push({ path: "/v1/logs", body: encodeLogs(this.resAttrs, this.logs), count: this.logs.length });
      this.logs = [];
    }
    if (this.metrics.length) {
      out.push({ path: "/v1/metrics", body: encodeMetrics(this.resAttrs, this.metrics), count: this.metrics.length });
      this.metrics = [];
    }
    return out;
  }

  /** logs may route through the symbolicator (logsEndpoint); other signals go direct.
   * `direct` forces the plain OTLP endpoint (symbolicator-down fallback). */
  private baseFor(path: string, direct = false): string {
    return !direct && path === "/v1/logs" && this.opts.logsEndpoint
      ? this.opts.logsEndpoint
      : (this.opts.endpoint as string);
  }

  flush(): void {
    if (this.retryDelay > 0) return; // backoff in progress; queue keeps (bounded) buffering
    const batches = this.drain();
    for (const b of batches) this.send(b.path, b.body, b.count, 0);
  }

  /** One warning even without debug:true — a silently dead pipeline is the worst
   * failure mode (adblocker, missing collector CORS, endpoint typo all end here). */
  private warnUnreachable(count: number, url: string): void {
    if (!this.warnedUnreachable) {
      this.warnedUnreachable = true;
      console.warn(
        `[glasspane] dropped ${evts(count)} after retries — ${url} is unreachable, ` +
          `CORS-blocked, or blocked by an extension. If SigNoz shows nothing, check ` +
          `receivers.otlp.protocols.http.cors.allowed_origins on your collector (README §CORS). ` +
          `Further drops are logged only with debug:true.`,
      );
    } else if (this.opts.debug) {
      console.warn(`[glasspane] dropped ${evts(count)} after retries (${url})`);
    }
  }

  private send(path: string, body: unknown, count: number, attempt: number, direct = false): void {
    if (this.opts.exporter === "console" || !this.opts.endpoint) {
      // Offline/demo fallback: batches are visible, not lost.
      // eslint-disable-next-line no-console
      console.log(`[glasspane] ${path} (${evts(count)})`, body);
      this.sent += count;
      return;
    }
    const url = this.baseFor(path, direct) + path;
    this.fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.opts.headers },
      body: JSON.stringify(body),
      keepalive: true,
    })
      .then((r) => {
        if (r.status === 400) {
          // Permanent rejection (malformed payload): retrying can't help — count it
          // honestly as dropped, never as sent (P2).
          this.dropped += count;
          if (this.opts.debug) console.warn(`[glasspane] ${url} rejected batch with 400 — ${evts(count)} dropped`);
          this.retryDelay = 0;
          return;
        }
        if (!r.ok) throw new Error("http " + r.status);
        this.sent += count;
        this.retryDelay = 0;
      })
      .catch(() => {
        // capped exponential backoff, bounded retries (NFR-5)
        if (attempt >= 3) {
          // Symbolicator-down fallback: error telemetry matters most exactly when things
          // fail — if the symbolicator route is dead, post logs straight to the OTLP
          // endpoint (they arrive unsymbolicated rather than not at all).
          if (!direct && path === "/v1/logs" && this.opts.logsEndpoint && this.opts.logsEndpoint !== this.opts.endpoint) {
            if (this.opts.debug) console.warn("[glasspane] symbolicator unreachable — sending logs directly to the OTLP endpoint");
            this.send(path, body, count, 0, true);
            return;
          }
          this.dropped += count;
          this.warnUnreachable(count, url);
          return;
        }
        const delay = Math.min(30000, 1000 * 2 ** attempt);
        this.retryDelay = delay;
        setTimeout(() => {
          this.retryDelay = 0;
          this.send(path, body, count, attempt + 1, direct);
        }, delay);
      });
  }

  /** Synchronous best-effort delivery on unload via navigator.sendBeacon (NFR-5).
   * Payloads are chunked to stay under the ~64 KB sendBeacon/keepalive body cap —
   * a busy session's end-of-session data used to vanish in one oversized Blob (P3). */
  flushBeacon(): void {
    const groups: { path: string; events: unknown[]; encode: (evs: never) => unknown }[] = [
      { path: "/v1/traces", events: this.spans, encode: (evs: SpanEvent[]) => encodeTraces(this.resAttrs, evs) },
      { path: "/v1/logs", events: this.logs, encode: (evs: LogEvent[]) => encodeLogs(this.resAttrs, evs) },
      { path: "/v1/metrics", events: this.metrics, encode: (evs: MetricEvent[]) => encodeMetrics(this.resAttrs, evs) },
    ];
    this.spans = [];
    this.logs = [];
    this.metrics = [];
    for (const g of groups) {
      if (!g.events.length) continue;
      if (this.opts.exporter === "console" || !this.opts.endpoint) {
        console.log(`[glasspane] beacon ${g.path} (${evts(g.events.length)})`, (g.encode as (e: unknown[]) => unknown)(g.events));
        this.sent += g.events.length;
        continue;
      }
      const url = this.baseFor(g.path) + g.path;
      for (const chunk of chunkBySize(g.events, g.encode as (e: unknown[]) => unknown, BEACON_CHUNK_BYTES)) {
        const body = JSON.stringify((g.encode as (e: unknown[]) => unknown)(chunk));
        let ok = false;
        try {
          ok = navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
        } catch {
          ok = false;
        }
        if (!ok) {
          // fallback: keepalive fetch (may still complete during unload)
          try {
            this.fetchImpl(url, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...this.opts.headers },
              body,
              keepalive: true,
            }).catch(() => {});
          } catch {
            /* ignore */
          }
        }
        this.sent += chunk.length;
      }
    }
  }
}

/** Sliding-window rate limiter: hard cap events/min/session (NFR-6). */
export class RateLimiter {
  private windowStart = 0;
  private count = 0;
  dropped = 0;

  constructor(private maxPerMinute: number, private now: () => number = Date.now) {}

  allow(): boolean {
    const t = this.now();
    if (t - this.windowStart >= 60_000) {
      this.windowStart = t;
      this.count = 0;
    }
    if (this.count >= this.maxPerMinute) {
      this.dropped++;
      return false;
    }
    this.count++;
    return true;
  }
}
