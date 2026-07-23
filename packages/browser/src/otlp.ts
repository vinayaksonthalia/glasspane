/** Minimal OTLP/HTTP JSON encoders (traces / logs / metrics).
 *
 * Deliberately NOT the OTel JS SDK: that stack is ~40-60 KB gz and would bust the ≤15 KB
 * budget on its own (NFR-1). OTLP JSON is a small stable wire format; we emit it directly
 * with full semantic-convention attribute names, so the output is indistinguishable from
 * "real" OTel to any backend (NFR-7). */

import { toNanos } from "./ids";
import type { AttrValue } from "./privacy";

export type Attrs = Record<string, AttrValue>;

export interface SpanEvent {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  /** OTLP SpanKind: 1 internal, 3 client */
  kind: number;
  startMs: number;
  endMs: number;
  attrs: Attrs;
  /** OTLP status code: 0 unset, 1 ok, 2 error */
  statusCode?: number;
  statusMessage?: string;
}

export interface LogEvent {
  timeMs: number;
  severityNumber: number;
  severityText: string;
  body: string;
  attrs: Attrs;
  traceId?: string;
  spanId?: string;
}

export interface MetricEvent {
  type: "histogram" | "counter";
  name: string;
  unit: string;
  value: number;
  attrs: Attrs;
  timeMs: number;
  /** explicit bucket bounds for histogram points */
  bounds?: number[];
}

interface KV {
  key: string;
  value: { stringValue?: string; doubleValue?: number; intValue?: string; boolValue?: boolean };
}

export function encodeAttrs(attrs: Attrs): KV[] {
  const out: KV[] = [];
  for (const key in attrs) {
    const v = attrs[key];
    if (typeof v === "string") out.push({ key, value: { stringValue: v } });
    else if (typeof v === "boolean") out.push({ key, value: { boolValue: v } });
    else if (Number.isInteger(v)) out.push({ key, value: { intValue: String(v) } });
    else out.push({ key, value: { doubleValue: v } });
  }
  return out;
}

const SCOPE = { name: "@glasspane/browser", version: "0.1.0" };

function resource(resAttrs: Attrs) {
  return { attributes: encodeAttrs(resAttrs) };
}

export function encodeTraces(resAttrs: Attrs, spans: SpanEvent[]): unknown {
  return {
    resourceSpans: [
      {
        resource: resource(resAttrs),
        scopeSpans: [
          {
            scope: SCOPE,
            spans: spans.map((s) => ({
              traceId: s.traceId,
              spanId: s.spanId,
              parentSpanId: s.parentSpanId || undefined,
              name: s.name,
              kind: s.kind,
              startTimeUnixNano: toNanos(s.startMs),
              endTimeUnixNano: toNanos(s.endMs),
              attributes: encodeAttrs(s.attrs),
              status: { code: s.statusCode || 0, message: s.statusMessage || undefined },
            })),
          },
        ],
      },
    ],
  };
}

export function encodeLogs(resAttrs: Attrs, logs: LogEvent[]): unknown {
  return {
    resourceLogs: [
      {
        resource: resource(resAttrs),
        scopeLogs: [
          {
            scope: SCOPE,
            logRecords: logs.map((l) => ({
              timeUnixNano: toNanos(l.timeMs),
              severityNumber: l.severityNumber,
              severityText: l.severityText,
              body: { stringValue: l.body },
              attributes: encodeAttrs(l.attrs),
              traceId: l.traceId || undefined,
              spanId: l.spanId || undefined,
            })),
          },
        ],
      },
    ],
  };
}

function histPoint(m: MetricEvent) {
  const bounds = m.bounds || [];
  const bucketCounts = new Array(bounds.length + 1).fill("0");
  let i = 0;
  while (i < bounds.length && m.value > bounds[i]) i++;
  bucketCounts[i] = "1";
  return {
    startTimeUnixNano: toNanos(m.timeMs),
    timeUnixNano: toNanos(m.timeMs),
    count: "1",
    sum: m.value,
    min: m.value,
    max: m.value,
    bucketCounts,
    explicitBounds: bounds,
    attributes: encodeAttrs(m.attrs),
  };
}

export function encodeMetrics(resAttrs: Attrs, metrics: MetricEvent[]): unknown {
  // group data points by (name,type)
  const byName = new Map<string, MetricEvent[]>();
  for (const m of metrics) {
    const k = m.type + ":" + m.name;
    const arr = byName.get(k) || [];
    arr.push(m);
    byName.set(k, arr);
  }
  const DELTA = 1; // AGGREGATION_TEMPORALITY_DELTA
  const out: unknown[] = [];
  for (const [, arr] of byName) {
    const m0 = arr[0];
    if (m0.type === "histogram") {
      out.push({
        name: m0.name,
        unit: m0.unit,
        histogram: { aggregationTemporality: DELTA, dataPoints: arr.map(histPoint) },
      });
    } else {
      out.push({
        name: m0.name,
        unit: m0.unit,
        sum: {
          aggregationTemporality: DELTA,
          isMonotonic: true,
          dataPoints: arr.map((m) => ({
            startTimeUnixNano: toNanos(m.timeMs),
            timeUnixNano: toNanos(m.timeMs),
            asDouble: m.value,
            attributes: encodeAttrs(m.attrs),
          })),
        },
      });
    }
  }
  return {
    resourceMetrics: [
      { resource: resource(resAttrs), scopeMetrics: [{ scope: SCOPE, metrics: out }] },
    ],
  };
}
