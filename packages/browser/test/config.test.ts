import { describe, expect, it } from "vitest";
import { configFromScript, killSwitchActive, resolveConfig } from "../src/config";

describe("config", () => {
  it("kill switch matches ?glasspane=off only (NFR-6)", () => {
    expect(killSwitchActive("?glasspane=off")).toBe(true);
    expect(killSwitchActive("?a=1&glasspane=off&b=2")).toBe(true);
    expect(killSwitchActive("?glasspane=offset")).toBe(false);
    expect(killSwitchActive("")).toBe(false);
  });

  it("resolves safe defaults", () => {
    const c = resolveConfig({});
    expect(c.exporter).toBe("console"); // no endpoint → offline fallback
    expect(c.sampleRate).toBe(1);
    expect(c.maxEventsPerMinute).toBe(1000);
    expect(c.maxEventsPerSession).toBe(5000);
    expect(c.respectDoNotTrack).toBe(true);
  });

  it("clamps sampleRate and strips trailing slash from endpoint", () => {
    const c = resolveConfig({ endpoint: "http://x:4318/", sampleRate: 7 });
    expect(c.endpoint).toBe("http://x:4318");
    expect(c.sampleRate).toBe(1);
    expect(c.exporter).toBe("otlp");
  });

  it("reads config from script data-* attributes (FR-1)", () => {
    const el = document.createElement("script");
    el.setAttribute("data-endpoint", "http://localhost:4318");
    el.setAttribute("data-app", "webshop");
    el.setAttribute("data-release", "1.4.2");
    el.setAttribute("data-sample-rate", "0.5");
    el.setAttribute("data-propagate", "https://api.example.com, https://api2.example.com");
    const c = configFromScript(el);
    expect(c.endpoint).toBe("http://localhost:4318");
    expect(c.app).toBe("webshop");
    expect(c.release).toBe("1.4.2");
    expect(c.sampleRate).toBe(0.5);
    expect(c.propagateTraceHeaderCorsUrls).toEqual(["https://api.example.com", "https://api2.example.com"]);
  });
});
