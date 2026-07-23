import { describe, expect, it } from "vitest";
import { encodeAttrs, encodeLogs, encodeMetrics, encodeTraces } from "../src/otlp";

const RES = { "service.name": "test-app", "service.version": "1.0.0" };

describe("OTLP JSON encoding (NFR-7 wire compat)", () => {
  it("encodes typed attributes per the OTLP AnyValue shapes", () => {
    expect(encodeAttrs({ s: "x", i: 3, d: 1.5, b: true })).toEqual([
      { key: "s", value: { stringValue: "x" } },
      { key: "i", value: { intValue: "3" } },
      { key: "d", value: { doubleValue: 1.5 } },
      { key: "b", value: { boolValue: true } },
    ]);
  });

  it("encodes spans under resourceSpans/scopeSpans with nano string timestamps", () => {
    const body = encodeTraces(RES, [
      {
        traceId: "a".repeat(32),
        spanId: "b".repeat(16),
        name: "HTTP GET",
        kind: 3,
        startMs: 1700000000000,
        endMs: 1700000000123,
        attrs: { "http.request.method": "GET" },
        statusCode: 0,
      },
    ]) as any;
    const span = body.resourceSpans[0].scopeSpans[0].spans[0];
    expect(span.traceId).toHaveLength(32);
    expect(span.startTimeUnixNano).toBe("1700000000000000000");
    expect(span.endTimeUnixNano).toBe("1700000000123000000");
    expect(span.kind).toBe(3);
    expect(body.resourceSpans[0].resource.attributes).toContainEqual({
      key: "service.name",
      value: { stringValue: "test-app" },
    });
  });

  it("encodes logs with severity + body", () => {
    const body = encodeLogs(RES, [
      { timeMs: 1700000000000, severityNumber: 17, severityText: "ERROR", body: "boom", attrs: { "exception.type": "TypeError" } },
    ]) as any;
    const rec = body.resourceLogs[0].scopeLogs[0].logRecords[0];
    expect(rec.severityNumber).toBe(17);
    expect(rec.body).toEqual({ stringValue: "boom" });
  });

  it("encodes a histogram point with correct bucket placement", () => {
    const body = encodeMetrics(RES, [
      { type: "histogram", name: "browser.web_vitals.lcp", unit: "ms", value: 2600, attrs: {}, timeMs: 1, bounds: [2500, 4000] },
    ]) as any;
    const m = body.resourceMetrics[0].scopeMetrics[0].metrics[0];
    expect(m.histogram.aggregationTemporality).toBe(1); // delta
    const dp = m.histogram.dataPoints[0];
    expect(dp.count).toBe("1");
    expect(dp.sum).toBe(2600);
    expect(dp.bucketCounts).toEqual(["0", "1", "0"]); // 2500 < 2600 ≤ 4000
    expect(dp.explicitBounds).toEqual([2500, 4000]);
  });

  it("encodes counters as monotonic delta sums and groups by metric name", () => {
    const body = encodeMetrics(RES, [
      { type: "counter", name: "browser.errors.count", unit: "1", value: 1, attrs: {}, timeMs: 1 },
      { type: "counter", name: "browser.errors.count", unit: "1", value: 1, attrs: {}, timeMs: 2 },
    ]) as any;
    const metrics = body.resourceMetrics[0].scopeMetrics[0].metrics;
    expect(metrics).toHaveLength(1);
    expect(metrics[0].sum.isMonotonic).toBe(true);
    expect(metrics[0].sum.dataPoints).toHaveLength(2);
  });
});
