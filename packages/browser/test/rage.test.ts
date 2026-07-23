// rage.ts had zero unit tests (fix-crew edge inventory) — rage burst, dead click,
// the MutationObserver-less environment path, and the SDK-flush masking bug (P2).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import type { SpanEvent } from "../src/otlp";
import { initClickSignals } from "../src/rage";

const ENDPOINT = "http://localhost:4318";

function makeAgent(cfg: Record<string, unknown> = {}) {
  return new Agent({ exporter: "console", app: "test-app", ...cfg });
}

function wire(a: Agent) {
  const emitted: SpanEvent[] = [];
  vi.spyOn(a, "emitSpan").mockImplementation((s) => {
    emitted.push(s as SpanEvent);
  });
  initClickSignals(a);
  return emitted;
}

const interactions = (evs: SpanEvent[]) => evs.filter((s) => s.name === "user.interaction");

let btn: HTMLButtonElement;
const realFetch = window.fetch;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  btn = document.createElement("button");
  btn.id = "dead-button";
  document.body.appendChild(btn);
});

afterEach(() => {
  vi.useRealTimers();
  btn.remove();
  (window as any).fetch = realFetch;
});

function click(el: Element) {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("rage/dead click detection (FR-10)", () => {
  it("emits exactly one rage span per >=3-click burst on the same target", () => {
    const a = makeAgent();
    const emitted = wire(a);
    for (let i = 0; i < 5; i++) click(btn); // 5 fast clicks, same target
    const rage = interactions(emitted).filter((s) => s.attrs["interaction.rage_click"] === true);
    expect(rage).toHaveLength(1);
    expect(rage[0].attrs["interaction.target"]).toBe("button#dead-button");
  });

  it("emits a dead-click span when a click causes no mutation and no network", () => {
    const a = makeAgent();
    const emitted = wire(a);
    click(btn);
    vi.advanceTimersByTime(700); // past DEAD_WAIT_MS
    const dead = interactions(emitted).filter((s) => s.attrs["interaction.dead_click"] === true);
    expect(dead).toHaveLength(1);
  });

  it("suppresses the dead-click span when the click mutates the DOM", async () => {
    const a = makeAgent();
    const emitted = wire(a);
    btn.addEventListener("click", () => {
      document.body.appendChild(document.createElement("div"));
    });
    click(btn);
    // let the MutationObserver microtask deliver, then pass the window
    await vi.advanceTimersByTimeAsync(700);
    const dead = interactions(emitted).filter((s) => s.attrs["interaction.dead_click"] === true);
    expect(dead).toHaveLength(0);
  });

  it("suppresses the dead-click span when the click triggers real (non-SDK) network", async () => {
    const a = makeAgent({ endpoint: ENDPOINT });
    (window as any).fetch = ((..._args: unknown[]) => Promise.resolve({ ok: true })) as any;
    const emitted = wire(a); // rage wraps window.fetch (the stub) at init
    btn.addEventListener("click", () => {
      void window.fetch("/api/products"); // app traffic, not SDK traffic
    });
    click(btn);
    await vi.advanceTimersByTimeAsync(700);
    const dead = interactions(emitted).filter((s) => s.attrs["interaction.dead_click"] === true);
    expect(dead).toHaveLength(0);
  });

  it("does NOT let the SDK's own flush mask a dead click (P2 fix)", async () => {
    const a = makeAgent({ endpoint: ENDPOINT });
    (window as any).fetch = ((..._args: unknown[]) => Promise.resolve({ ok: true })) as any;
    const emitted = wire(a); // rage wraps window.fetch AFTER our stub
    btn.addEventListener("click", () => {
      // a coincidental SDK telemetry POST inside the 600 ms window
      void window.fetch(ENDPOINT + "/v1/traces", { method: "POST" });
    });
    click(btn);
    await vi.advanceTimersByTimeAsync(700);
    const dead = interactions(emitted).filter((s) => s.attrs["interaction.dead_click"] === true);
    expect(dead).toHaveLength(1); // SDK traffic ignored → the click is still dead
  });
});
