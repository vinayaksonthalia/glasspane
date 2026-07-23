import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";

function makeAgent(cfg: Record<string, unknown> = {}) {
  return new Agent({ exporter: "console", app: "test-app", ...cfg });
}
const span = () => ({ traceId: "a".repeat(32), spanId: "b".repeat(16), name: "s", kind: 1, startMs: 1, endMs: 2 });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe("Agent gates", () => {
  it("stamps session.id, user.pseudo_id and page.route on spans and logs", () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    const addLog = vi.spyOn(a.transport, "addLog");
    a.emitSpan(span());
    a.emitLog({ timeMs: 1, severityNumber: 17, severityText: "ERROR", body: "x" });
    for (const call of [addSpan.mock.calls[0][0], addLog.mock.calls[0][0]]) {
      expect(call.attrs["session.id"]).toBe(a.session.id);
      expect(call.attrs["user.pseudo_id"]).toBe(a.session.pseudoId);
      expect(call.attrs["page.route"]).toBeDefined();
    }
  });

  it("scrubs PII in span attributes by default", () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    a.emitSpan({ ...span(), attrs: { "url.full": "https://x.io/?token=sekret123&a=1" } });
    expect(addSpan.mock.calls[0][0].attrs["url.full"]).not.toContain("sekret123");
  });

  it("setConsent(false) halts all emission (NFR-3)", () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    a.setConsent(false);
    a.emitSpan(span());
    a.emitCounter("c", "1", 1, {});
    expect(addSpan).not.toHaveBeenCalled();
    a.setConsent(true);
    a.emitSpan(span());
    expect(addSpan).toHaveBeenCalledOnce();
  });

  it("sampleRate 0 drops the whole session", () => {
    const a = makeAgent({ sampleRate: 0 });
    const addSpan = vi.spyOn(a.transport, "addSpan");
    a.emitSpan(span());
    expect(addSpan).not.toHaveBeenCalled();
    expect(a.active).toBe(false);
  });

  it("enforces the per-session ceiling (NFR-6)", () => {
    const a = makeAgent({ maxEventsPerSession: 2 });
    const addSpan = vi.spyOn(a.transport, "addSpan");
    a.emitSpan(span());
    a.emitSpan(span());
    a.emitSpan(span());
    expect(addSpan).toHaveBeenCalledTimes(2);
  });
});

describe("cardinality guard (NFR-4)", () => {
  it("throws in debug mode when session.id lands on a histogram", () => {
    const a = makeAgent({ debug: true });
    expect(() =>
      a.emitHistogram("browser.web_vitals.lcp", "ms", 100, { "session.id": "x" }),
    ).toThrow(/cardinality guard/);
  });

  it("strips high-card keys silently in prod mode", () => {
    const a = makeAgent();
    const addMetric = vi.spyOn(a.transport, "addMetric");
    a.emitHistogram("browser.web_vitals.lcp", "ms", 100, {
      "session.id": "x",
      "user.pseudo_id": "y",
      "page.route": "/order/:id",
    });
    const attrs = addMetric.mock.calls[0][0].attrs;
    expect(attrs["session.id"]).toBeUndefined();
    expect(attrs["user.pseudo_id"]).toBeUndefined();
    expect(attrs["page.route"]).toBe("/order/:id");
  });

  // Regression for TELELENS live-scan finding F-024: the old "session ids on
  // counters only" carve-out shipped one time series per session on
  // browser.sessions.count. The guard now covers EVERY metric instrument.
  it("strips session-scoped ids from counters too (F-024, found by TELELENS)", () => {
    const a = makeAgent();
    const addMetric = vi.spyOn(a.transport, "addMetric");
    a.emitCounter("browser.sessions.count", "1", 1, {
      "session.id": "x",
      "user.pseudo_id": "y",
      "page.route": "/order/:id",
    });
    const attrs = addMetric.mock.calls[0][0].attrs;
    expect(attrs["session.id"]).toBeUndefined();
    expect(attrs["user.pseudo_id"]).toBeUndefined();
    expect(attrs["page.route"]).toBe("/order/:id");
  });

  it("throws in debug mode when session.id lands on a counter", () => {
    const a = makeAgent({ debug: true });
    expect(() =>
      a.emitCounter("browser.sessions.count", "1", 1, { "session.id": "x" }),
    ).toThrow(/cardinality guard/);
  });

  it("metricAttrs is a fixed low-cardinality label set", () => {
    const a = makeAgent();
    expect(Object.keys(a.metricAttrs()).sort()).toEqual(["connection.type", "device.type", "page.route"]);
  });
});
