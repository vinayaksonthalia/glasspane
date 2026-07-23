import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import { instrumentFetch } from "../src/fetchxhr";
import { _resetInteractions, initInteractionTracing } from "../src/interaction";

function makeAgent(cfg: Record<string, unknown> = {}) {
  return new Agent({ exporter: "console", app: "test-app", ...cfg });
}

const fetchMock = vi.fn((_input: any, _init?: RequestInit) => {
  return Promise.resolve({ ok: true, status: 200 } as Response);
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockClear();
  (window as any).fetch = fetchMock;
  _resetInteractions();
});

afterEach(() => {
  _resetInteractions();
});

function click(el: Element) {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("interaction tracing (click roots the trace)", () => {
  it("parents a fetch started after a click under a user.click root span", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    initInteractionTracing(a);
    instrumentFetch(a);

    const btn = document.createElement("button");
    btn.id = "checkout";
    document.body.appendChild(btn);
    click(btn);
    await window.fetch("/api/checkout", { method: "POST" });
    await vi.waitFor(() => expect(addSpan.mock.calls.length).toBeGreaterThanOrEqual(2));

    const spans = addSpan.mock.calls.map((c) => c[0]);
    const clickSpan = spans.find((s) => s.name === "user.click")!;
    const httpSpan = spans.find((s) => s.name === "HTTP POST")!;
    expect(clickSpan).toBeTruthy();
    expect(clickSpan.attrs["interaction.target"]).toBe("button#checkout");
    expect(clickSpan.attrs["interaction.request_count"]).toBe(1);
    // same trace, click is the root, fetch is its child
    expect(httpSpan.traceId).toBe(clickSpan.traceId);
    expect(httpSpan.parentSpanId).toBe(clickSpan.spanId);
    expect(clickSpan.parentSpanId).toBeUndefined();
    btn.remove();
  });

  it("emits NO user.click span for clicks that cause no network activity", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    initInteractionTracing(a);
    instrumentFetch(a);

    const btn = document.createElement("button");
    document.body.appendChild(btn);
    click(btn);
    await new Promise((r) => setTimeout(r, 20));
    expect(addSpan.mock.calls.some((c) => c[0].name === "user.click")).toBe(false);
    btn.remove();
  });

  it("fetches with no preceding click still root their own trace", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    initInteractionTracing(a);
    instrumentFetch(a);
    await window.fetch("/api/products");
    await vi.waitFor(() => expect(addSpan).toHaveBeenCalled());
    const s = addSpan.mock.calls[0][0];
    expect(s.name).toBe("HTTP GET");
    expect(s.parentSpanId).toBeUndefined();
  });

  it("click span covers the full duration of its child fetches", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    initInteractionTracing(a);
    instrumentFetch(a);

    fetchMock.mockImplementationOnce(
      () => new Promise((r) => setTimeout(() => r({ ok: true, status: 200 } as Response), 30)),
    );
    const btn = document.createElement("button");
    document.body.appendChild(btn);
    click(btn);
    await window.fetch("/api/slow");
    await vi.waitFor(() => expect(addSpan.mock.calls.length).toBeGreaterThanOrEqual(2));
    const spans = addSpan.mock.calls.map((c) => c[0]);
    const clickSpan = spans.find((s) => s.name === "user.click")!;
    const httpSpan = spans.find((s) => s.name.startsWith("HTTP"))!;
    expect(clickSpan.endMs).toBeGreaterThanOrEqual(httpSpan.endMs);
    expect(clickSpan.startMs).toBeLessThanOrEqual(httpSpan.startMs);
    btn.remove();
  });
});

describe("feature-flag context (Glasspane.setFlags)", () => {
  it("stamps feature_flags on spans when set, omits when empty", async () => {
    const a = makeAgent();
    const addSpan = vi.spyOn(a.transport, "addSpan");
    instrumentFetch(a);
    await window.fetch("/api/one");
    a.flags = ["new-checkout", "express-pay"];
    await window.fetch("/api/two");
    await vi.waitFor(() => expect(addSpan.mock.calls.length).toBe(2));
    expect(addSpan.mock.calls[0][0].attrs["feature_flags"]).toBeUndefined();
    expect(addSpan.mock.calls[1][0].attrs["feature_flags"]).toBe(JSON.stringify(["new-checkout", "express-pay"]));
  });
});
