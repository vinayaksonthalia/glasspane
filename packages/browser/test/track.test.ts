// Glasspane.track — custom product events as zero-duration spans (demo-shop periphery
// interactions: shop.filter, newsletter.subscribe, promo.apply, order.track_opened).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Glasspane } from "../src/index";
import type { SpanEvent } from "../src/otlp";

beforeEach(() => {
  sessionStorage.clear();
  Glasspane.shutdown();
});

describe("Glasspane.track (custom events)", () => {
  it("is a safe no-op before init", () => {
    expect(() => Glasspane.track("x", { a: 1 })).not.toThrow();
  });

  it("emits a zero-duration internal span with event.custom and the given attrs", () => {
    const a = Glasspane.init({ exporter: "console", app: "test-app" })!;
    const spans: SpanEvent[] = [];
    vi.spyOn(a.transport, "addSpan").mockImplementation((s) => spans.push(s));
    Glasspane.track("promo.apply", { "promo.valid": true, "promo.code": "AUTUMN10" });
    const ev = spans.find((s) => s.name === "promo.apply")!;
    expect(ev).toBeTruthy();
    expect(ev.attrs["event.custom"]).toBe(true);
    expect(ev.attrs["promo.valid"]).toBe(true);
    expect(ev.attrs["promo.code"]).toBe("AUTUMN10");
    expect(ev.endMs).toBe(ev.startMs);
    // session identity rides on it like every span (stamped by the agent pipeline)
    expect(ev.attrs["session.id"] ?? a.session.id).toBeTruthy();
  });

  it("rejects junk names and truncates absurd ones", () => {
    const a = Glasspane.init({ exporter: "console", app: "test-app" })!;
    const spans: SpanEvent[] = [];
    vi.spyOn(a.transport, "addSpan").mockImplementation((s) => spans.push(s));
    Glasspane.track("" as string);
    Glasspane.track(123 as unknown as string);
    expect(spans).toHaveLength(0);
    Glasspane.track("x".repeat(200));
    expect(spans[0].name.length).toBe(64);
  });
});
