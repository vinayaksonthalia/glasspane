import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../src/agent";
import { captureError } from "../src/errors";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe("error capture (FR-5)", () => {
  it("maps an error to an OTel ERROR log with exception.* attrs", () => {
    const a = new Agent({ exporter: "console" });
    const addLog = vi.spyOn(a.transport, "addLog");
    captureError(a, {
      type: "TypeError",
      message: "t.map is not a function",
      stack: "TypeError: t.map is not a function\n    at http://localhost:3333/bundle.min.js:1:2345",
      source: "http://localhost:3333/bundle.min.js",
    });
    const l = addLog.mock.calls[0][0];
    expect(l.severityNumber).toBe(17);
    expect(l.severityText).toBe("ERROR");
    expect(l.attrs["exception.type"]).toBe("TypeError");
    expect(l.attrs["exception.stacktrace"]).toContain("bundle.min.js:1:2345");
    expect(l.attrs["session.id"]).toBe(a.session.id);
  });

  it("increments the low-cardinality error counter alongside", () => {
    const a = new Agent({ exporter: "console" });
    const addMetric = vi.spyOn(a.transport, "addMetric");
    captureError(a, { type: "TypeError", message: "x", stack: "s" });
    const m = addMetric.mock.calls[0][0];
    expect(m.name).toBe("browser.errors.count");
    expect(m.type).toBe("counter");
    expect(m.attrs["session.id"]).toBeUndefined(); // route + type only
  });

  it("scrubs PII from message and stack", () => {
    const a = new Agent({ exporter: "console" });
    const addLog = vi.spyOn(a.transport, "addLog");
    captureError(a, {
      type: "Error",
      message: "failed for jane@corp.com",
      stack: "Error: failed for jane@corp.com\n    at checkout",
    });
    const l = addLog.mock.calls[0][0];
    expect(l.body).not.toContain("jane@corp.com");
    expect(l.attrs["exception.message"]).not.toContain("jane@corp.com");
    expect(l.attrs["exception.stacktrace"]).not.toContain("jane@corp.com");
  });
});
