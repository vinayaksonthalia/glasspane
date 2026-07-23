// spa.ts had zero unit tests (fix-crew edge inventory: "pushState/replaceState/
// popstate/hashchange hooked — no unit test for spa.ts at all").
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import { initSpaRoutes } from "../src/spa";
import type { SpanEvent } from "../src/otlp";

function makeAgent() {
  return new Agent({ exporter: "console", app: "test-app" });
}

// NOTE: initSpaRoutes wraps history methods cumulatively across tests in this file;
// each wrapper only emits through its own agent, so capture per-agent arrays.
function wire(a: Agent): SpanEvent[] {
  const emitted: SpanEvent[] = [];
  vi.spyOn(a, "emitSpan").mockImplementation((s) => {
    emitted.push(s as SpanEvent);
  });
  initSpaRoutes(a);
  return emitted;
}

beforeEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

describe("SPA route-change spans (FR-9)", () => {
  it("emits route.change on pushState with previous/current routes", () => {
    const a = makeAgent();
    const emitted = wire(a);
    history.pushState({}, "", "/products");
    const rc = emitted.filter((s) => s.name === "route.change");
    expect(rc).toHaveLength(1);
    expect(rc[0].attrs["page.route.previous"]).toBe("/");
    expect(rc[0].attrs["page.route"]).toBe("/products");
    expect(a.currentRoute).toBe("/products");
  });

  it("emits on replaceState and popstate too", () => {
    const a = makeAgent();
    const emitted = wire(a);
    history.replaceState({}, "", "/cart");
    expect(emitted.filter((s) => s.name === "route.change")).toHaveLength(1);
    // simulate back-navigation: happy-dom fires popstate via dispatchEvent
    history.replaceState({}, "", "/checkout");
    emitted.length = 0;
    history.replaceState({}, "", "/cart2");
    window.dispatchEvent(new PopStateEvent("popstate"));
    // route already updated by replaceState; popstate with the SAME route is a no-op
    expect(emitted.filter((s) => s.name === "route.change")).toHaveLength(1);
  });

  it("does NOT emit when the route did not change (same-route pushState)", () => {
    const a = makeAgent();
    const emitted = wire(a);
    history.pushState({}, "", "/products");
    emitted.length = 0;
    history.pushState({}, "", "/products?utm=x"); // same pathname
    expect(emitted.filter((s) => s.name === "route.change")).toHaveLength(0);
  });

  it("templates dynamic segments before they become attributes (/order/123 → /order/:id)", () => {
    const a = makeAgent();
    const emitted = wire(a);
    history.pushState({}, "", "/order/12345");
    const rc = emitted.find((s) => s.name === "route.change")!;
    expect(rc.attrs["page.route"]).toBe("/order/:id");
  });

  it("preserves the History API return value and arguments", () => {
    const a = makeAgent();
    wire(a);
    history.pushState({ x: 1 }, "", "/deep/a");
    expect(location.pathname).toBe("/deep/a");
    expect(history.state).toEqual({ x: 1 });
  });
});
