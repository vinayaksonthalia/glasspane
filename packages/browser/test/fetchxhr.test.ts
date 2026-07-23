import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import { instrumentFetch } from "../src/fetchxhr";

function makeAgent(cfg: Record<string, unknown> = {}) {
  return new Agent({ exporter: "console", app: "test-app", ...cfg });
}

let lastInit: RequestInit | undefined;
const fetchMock = vi.fn((_input: any, init?: RequestInit) => {
  lastInit = init;
  return Promise.resolve({ ok: true, status: 200 } as Response);
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  lastInit = undefined;
  fetchMock.mockClear();
  (window as any).fetch = fetchMock;
});

function header(name: string): string | null {
  return lastInit?.headers ? new Headers(lastInit.headers).get(name) : null;
}

describe("fetch instrumentation (FR-4)", () => {
  it("injects a W3C traceparent on same-origin requests", async () => {
    const a = makeAgent();
    instrumentFetch(a);
    await window.fetch("/api/products");
    const tp = header("traceparent");
    expect(tp).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });

  it("emits a CLIENT span with http semconv attrs and the same trace id", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    instrumentFetch(a);
    await window.fetch("/api/products", { method: "POST" });
    await vi.waitFor(() => expect(addSpan).toHaveBeenCalled());
    const s = addSpan.mock.calls[0][0];
    expect(s.name).toBe("HTTP POST");
    expect(s.kind).toBe(3);
    expect(s.attrs["http.request.method"]).toBe("POST");
    expect(s.attrs["http.response.status_code"]).toBe(200);
    // browser span roots the trace: header carries the SPAN's own ids
    expect(header("traceparent")).toContain(s.traceId);
    expect(header("traceparent")).toContain(s.spanId);
  });

  it("does NOT propagate to unlisted cross-origin hosts", async () => {
    const a = makeAgent();
    instrumentFetch(a);
    await window.fetch("https://third-party.example.com/x");
    expect(header("traceparent")).toBeNull();
  });

  it("propagates to allowlisted cross-origin backends", async () => {
    const a = makeAgent({ propagateTraceHeaderCorsUrls: ["https://api.example.com"] });
    instrumentFetch(a);
    await window.fetch("https://api.example.com/orders");
    expect(header("traceparent")).toMatch(/^00-/);
  });

  it("never instruments the SDK's own OTLP traffic (no loops)", async () => {
    const a = makeAgent({ endpoint: "http://localhost:4318", exporter: "console" });
    const addSpan = vi.spyOn(a.transport, "addSpan");
    instrumentFetch(a);
    await window.fetch("http://localhost:4318/v1/traces");
    expect(addSpan).not.toHaveBeenCalled();
    expect(header("traceparent")).toBeNull();
  });

  it("marks failed requests with error status", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    instrumentFetch(a);
    await expect(window.fetch("/api/down")).rejects.toThrow();
    await vi.waitFor(() => expect(addSpan).toHaveBeenCalled());
    expect(addSpan.mock.calls[0][0].statusCode).toBe(2);
  });

  it("scrubs tokens out of url.full on the span", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    instrumentFetch(a);
    await window.fetch("/cb?token=supersecretvalue");
    await vi.waitFor(() => expect(addSpan).toHaveBeenCalled());
    expect(addSpan.mock.calls[0][0].attrs["url.full"]).not.toContain("supersecretvalue");
  });
});
