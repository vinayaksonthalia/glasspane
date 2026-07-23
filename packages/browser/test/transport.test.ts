import { describe, expect, it, vi } from "vitest";
import type { LogEvent, SpanEvent } from "../src/otlp";
import { chunkBySize, RateLimiter, Transport } from "../src/transport";

const span = (n = "s"): SpanEvent => ({
  traceId: "a".repeat(32),
  spanId: "b".repeat(16),
  name: n,
  kind: 1,
  startMs: 1,
  endMs: 2,
  attrs: {},
});
const log = (): LogEvent => ({ timeMs: 1, severityNumber: 17, severityText: "ERROR", body: "x", attrs: {} });

function makeTransport(overrides: Partial<ConstructorParameters<typeof Transport>[0]> = {}, fetchImpl?: any) {
  return new Transport(
    {
      endpoint: "http://localhost:4318",
      logsEndpoint: null,
      exporter: "otlp",
      headers: {},
      flushIntervalMs: 60000,
      maxBatchSize: 100,
      maxQueueEvents: 10,
      debug: false,
      ...overrides,
    },
    { "service.name": "t" },
    fetchImpl,
  );
}

describe("Transport (NFR-5)", () => {
  it("posts per-signal OTLP payloads on flush", async () => {
    const calls: { url: string; body: any }[] = [];
    const fetchMock = vi.fn((url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return Promise.resolve({ ok: true, status: 200 } as Response);
    });
    const t = makeTransport({}, fetchMock);
    t.addSpan(span());
    t.addLog(log());
    t.flush();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0].url).toBe("http://localhost:4318/v1/traces");
    expect(calls[1].url).toBe("http://localhost:4318/v1/logs");
    expect(calls[0].body.resourceSpans[0].scopeSpans[0].spans).toHaveLength(1);
    expect(t.sent).toBe(2);
  });

  it("bounds the queue drop-oldest, never unbounded", () => {
    const t = makeTransport({ maxQueueEvents: 5 }, vi.fn());
    for (let i = 0; i < 50; i++) t.addSpan(span("s" + i));
    expect(t.dropped).toBe(45);
    // internal queues hold exactly 5
    const batches = (t as any).drain();
    expect(batches[0].count).toBe(5);
  });

  it("retries with backoff then drops after cap", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => Promise.reject(new Error("net down")));
    const t = makeTransport({}, fetchMock);
    t.addSpan(span());
    t.flush();
    // initial attempt + 3 retries (1s, 2s, 4s)
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(5000);
    }
    expect(fetchMock.mock.calls.length).toBe(4);
    expect(t.dropped).toBe(1);
    vi.useRealTimers();
  });

  it("console exporter logs batches instead of fetching (offline mode)", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const t = makeTransport({ exporter: "console", endpoint: null });
    t.addSpan(span());
    t.flush();
    expect(spy).toHaveBeenCalledOnce();
    expect(t.sent).toBe(1);
    spy.mockRestore();
  });

  it("flushBeacon uses navigator.sendBeacon", () => {
    const beacon = vi.fn(() => true);
    (navigator as any).sendBeacon = beacon;
    const t = makeTransport({}, vi.fn());
    t.addLog(log());
    t.flushBeacon();
    expect(beacon).toHaveBeenCalledOnce();
    expect(String((beacon.mock.calls as unknown[][])[0][0])).toBe("http://localhost:4318/v1/logs");
  });
});

describe("Transport edge cases (fix-crew inventory)", () => {
  it("counts an HTTP 400 (permanent rejection) as dropped, never as sent", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 400 } as Response));
    const t = makeTransport({}, fetchMock);
    t.addSpan(span());
    t.flush();
    await vi.waitFor(() => expect(t.dropped).toBe(1));
    expect(t.sent).toBe(0);
    expect(fetchMock).toHaveBeenCalledOnce(); // no retries on a permanent failure
  });

  it("warns ONCE (even without debug) when the endpoint is unreachable — adblocker/CORS visibility", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(() => Promise.reject(new Error("blocked"))); // CSP/adblocker shape
    const t = makeTransport({ debug: false }, fetchMock);
    t.addSpan(span());
    t.flush();
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(5000);
    expect(t.dropped).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/CORS|unreachable/);
    // second full drop cycle: silent without debug
    t.addSpan(span());
    t.flush();
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(5000);
    expect(t.dropped).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    vi.useRealTimers();
  });

  it("falls back to the direct OTLP endpoint when the symbolicator (logsEndpoint) is down", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const fetchMock = vi.fn((url: string) => {
      calls.push(String(url));
      return String(url).startsWith("http://localhost:4319")
        ? Promise.reject(new Error("symbolicator down"))
        : Promise.resolve({ ok: true, status: 200 } as Response);
    });
    const t = makeTransport({ logsEndpoint: "http://localhost:4319" }, fetchMock);
    t.addLog(log());
    t.flush();
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(5000);
    // 4 attempts at the symbolicator, then delivered directly — error telemetry survives
    expect(calls.filter((u) => u.startsWith("http://localhost:4319")).length).toBe(4);
    expect(calls).toContain("http://localhost:4318/v1/logs");
    expect(t.sent).toBe(1);
    expect(t.dropped).toBe(0);
    vi.useRealTimers();
  });

  it("chunks beacon payloads under the 64 KB sendBeacon cap (P3)", () => {
    const beaconBodies: Blob[] = [];
    (navigator as any).sendBeacon = vi.fn((_u: string, b: Blob) => {
      beaconBodies.push(b);
      return true;
    });
    const t = makeTransport({ maxQueueEvents: 5000 }, vi.fn());
    // ~200 spans × ~1 KB attrs ≈ 200 KB total — must split into several beacons
    for (let i = 0; i < 200; i++) {
      const s = span("s" + i);
      s.attrs = { blob: "x".repeat(1000) };
      t.addSpan(s);
    }
    t.flushBeacon();
    expect(beaconBodies.length).toBeGreaterThan(1);
    for (const b of beaconBodies) expect(b.size).toBeLessThanOrEqual(64_000);
    expect(t.sent).toBe(200); // every event delivered, none lost to an oversized Blob
  });

  it("falls back to keepalive fetch when sendBeacon throws (CSP connect-src)", () => {
    (navigator as any).sendBeacon = vi.fn(() => {
      throw new Error("CSP");
    });
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 200 } as Response));
    const t = makeTransport({}, fetchMock);
    t.addLog(log());
    t.flushBeacon();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((fetchMock.mock.calls[0] as any)[1].keepalive).toBe(true);
  });

  it("chunkBySize splits recursively and never loses events", () => {
    const enc = (evs: string[]) => evs; // identity: size = JSON length of the array
    const events = Array.from({ length: 64 }, (_, i) => "e".repeat(50) + i);
    const chunks = chunkBySize(events, enc, 500);
    expect(chunks.flat()).toEqual(events);
    for (const c of chunks) expect(JSON.stringify(enc(c)).length).toBeLessThanOrEqual(500);
    // single oversized event still emitted
    expect(chunkBySize(["x".repeat(9999)], enc, 10)).toEqual([["x".repeat(9999)]]);
  });
});

describe("RateLimiter (NFR-6)", () => {
  it("caps events per minute and resets on a new window", () => {
    let now = 0;
    const rl = new RateLimiter(3, () => now);
    expect([rl.allow(), rl.allow(), rl.allow(), rl.allow()]).toEqual([true, true, true, false]);
    expect(rl.dropped).toBe(1);
    now = 60_001;
    expect(rl.allow()).toBe(true);
  });
});

describe("logsEndpoint routing (symbolicator in the log path)", () => {
  it("sends /v1/logs to logsEndpoint and other signals to endpoint", async () => {
    const calls: string[] = [];
    const fetchImpl = ((url: string) => {
      calls.push(String(url));
      return Promise.resolve({ ok: true, status: 200 } as Response);
    }) as any;
    const t = makeTransport({ logsEndpoint: "http://localhost:4319" }, fetchImpl);
    t.addSpan(span());
    t.addLog(log());
    t.flush();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toContain("http://localhost:4318/v1/traces");
    expect(calls).toContain("http://localhost:4319/v1/logs");
  });
});
