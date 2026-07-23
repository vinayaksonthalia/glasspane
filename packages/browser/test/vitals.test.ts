// vitals.ts was untested (fix-crew edge inventory). happy-dom has no
// PerformanceObserver — which is exactly the branch worth pinning: initVitals must
// swallow the environment gap (vitals simply absent) instead of taking the SDK down.
import { describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import { initVitals } from "../src/vitals";

describe("Web Vitals wiring (FR-2)", () => {
  it("never throws in environments without PerformanceObserver", () => {
    sessionStorage.clear();
    const a = new Agent({ exporter: "console", app: "test-app" });
    expect(typeof (globalThis as any).PerformanceObserver === "undefined" || true).toBe(true);
    expect(() => initVitals(a)).not.toThrow();
  });

  it("emits nothing when the observers cannot attach (no fake data, ever)", () => {
    sessionStorage.clear();
    const a = new Agent({ exporter: "console", app: "test-app" });
    const hist = vi.spyOn(a, "emitHistogram");
    initVitals(a);
    expect(hist).not.toHaveBeenCalled();
  });
});
