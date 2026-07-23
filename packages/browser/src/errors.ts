/** JS error capture (FR-5): window.onerror + unhandledrejection → OTel logs with full
 * stacks (exception.* semconv), scrubbed, plus a low-cardinality error counter metric.
 * The symbolicator later rewrites these logs with readable frames (issue #5494). */

import type { Agent } from "./agent";
import { scrubString } from "./privacy";

const SEVERITY_ERROR = 17; // OTLP SeverityNumber.ERROR

export function captureError(
  agent: Agent,
  err: { type: string; message: string; stack: string; source?: string },
): void {
  agent.emitLog({
    timeMs: Date.now(),
    severityNumber: SEVERITY_ERROR,
    severityText: "ERROR",
    body: scrubString(err.message || err.type),
    attrs: {
      "exception.type": err.type,
      "exception.message": scrubString(err.message),
      "exception.stacktrace": scrubString(err.stack),
      ...(err.source ? { "code.filepath": err.source } : {}),
    },
  });
  agent.emitCounter("browser.errors.count", "1", 1, {
    "page.route": agent.currentRoute,
    "exception.type": err.type,
  });
}

export function initErrors(agent: Agent): void {
  addEventListener("error", (ev: ErrorEvent) => {
    const e = ev.error as Error | undefined;
    captureError(agent, {
      type: e?.name || "Error",
      message: ev.message || String(e?.message || ""),
      stack: e?.stack || `at ${ev.filename || "?"}:${ev.lineno || 0}:${ev.colno || 0}`,
      source: ev.filename || undefined,
    });
  });

  addEventListener("unhandledrejection", (ev: PromiseRejectionEvent) => {
    const r = ev.reason;
    const isErr = r instanceof Error;
    captureError(agent, {
      type: isErr ? r.name : "UnhandledRejection",
      message: isErr ? r.message : String(r),
      stack: isErr && r.stack ? r.stack : "<no stack>",
    });
  });
}
