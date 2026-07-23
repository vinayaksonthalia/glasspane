/** fetch/XHR instrumentation (FR-4 — the money feature): every request becomes a CLIENT
 * span and, for allowed origins, carries a W3C `traceparent` header whose trace id the
 * instrumented backend continues — so the browser span is the ROOT of the distributed
 * trace in SigNoz: click → fetch → gateway → service → SQL, one trace_id. */

import type { Agent } from "./agent";
import { newSpanId, newTraceId, traceparent } from "./ids";
import { attachToInteraction } from "./interaction";
import { scrubUrl } from "./privacy";

const SPAN_KIND_CLIENT = 3;

function shouldPropagate(url: string, allow: (string | RegExp)[]): boolean {
  try {
    const u = new URL(url, location.href);
    if (u.origin === location.origin) return true; // same-origin: always safe
    return allow.some((p) => (typeof p === "string" ? url.startsWith(p) || u.origin === p : p.test(url)));
  } catch {
    return false;
  }
}

function isSdkTraffic(url: string, agent: Agent): boolean {
  const { endpoint, logsEndpoint } = agent.cfg;
  return (!!endpoint && url.startsWith(endpoint)) || (!!logsEndpoint && url.startsWith(logsEndpoint));
}

export function finishHttpSpan(
  agent: Agent,
  ids: { traceId: string; spanId: string; parentSpanId?: string },
  method: string,
  url: string,
  startMs: number,
  status: number,
  errMsg?: string,
): void {
  let host = "";
  try {
    host = new URL(url, location.href).host;
  } catch {
    /* keep empty */
  }
  agent.emitSpan({
    traceId: ids.traceId,
    spanId: ids.spanId,
    parentSpanId: ids.parentSpanId,
    name: "HTTP " + method,
    kind: SPAN_KIND_CLIENT,
    startMs,
    endMs: Date.now(),
    statusCode: errMsg || status >= 400 ? 2 : 0,
    statusMessage: errMsg,
    attrs: {
      "http.request.method": method,
      "url.full": scrubUrl(url),
      "server.address": host,
      ...(status ? { "http.response.status_code": status } : {}),
    },
  });
}

export function instrumentFetch(agent: Agent): void {
  const orig = window.fetch;
  if (!orig) return;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (isSdkTraffic(url, agent) || !agent.active) {
      return orig.call(window, input as RequestInfo, init);
    }
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    // a recent user click roots the trace (interaction tracing); otherwise this fetch does
    const inter = attachToInteraction(agent);
    const ids = inter
      ? { traceId: inter.traceId, spanId: newSpanId(), parentSpanId: inter.parentSpanId }
      : { traceId: newTraceId(), spanId: newSpanId(), parentSpanId: undefined };
    const start = Date.now();

    if (shouldPropagate(url, agent.cfg.propagateTraceHeaderCorsUrls)) {
      const tp = traceparent(ids.traceId, ids.spanId, true);
      if (input instanceof Request && !init) {
        input.headers.set("traceparent", tp);
      } else {
        init = init || {};
        const h = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        h.set("traceparent", tp);
        init.headers = h;
      }
    }

    return orig.call(window, input as RequestInfo, init).then(
      (res) => {
        finishHttpSpan(agent, ids, method, url, start, res.status);
        inter?.settle();
        return res;
      },
      (err) => {
        finishHttpSpan(agent, ids, method, url, start, 0, String(err));
        inter?.settle();
        throw err;
      },
    );
  };
}

interface XhrMeta {
  ids: { traceId: string; spanId: string; parentSpanId?: string };
  method: string;
  url: string;
  start: number;
  settle?: () => void;
}

export function instrumentXhr(agent: Agent): void {
  if (typeof XMLHttpRequest === "undefined") return;
  const proto = XMLHttpRequest.prototype;
  const origOpen = proto.open;
  const origSend = proto.send;
  const meta = new WeakMap<XMLHttpRequest, XhrMeta>();

  proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    const u = String(url);
    if (!isSdkTraffic(u, agent) && agent.active) {
      const inter = attachToInteraction(agent);
      meta.set(this, {
        ids: inter
          ? { traceId: inter.traceId, spanId: newSpanId(), parentSpanId: inter.parentSpanId }
          : { traceId: newTraceId(), spanId: newSpanId() },
        method: method.toUpperCase(),
        url: u,
        start: 0,
        settle: inter?.settle,
      });
    }
    // @ts-expect-error variadic passthrough of async/user/password
    return origOpen.call(this, method, url, ...rest);
  };

  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    if (m) {
      m.start = Date.now();
      if (shouldPropagate(m.url, agent.cfg.propagateTraceHeaderCorsUrls)) {
        try {
          this.setRequestHeader("traceparent", traceparent(m.ids.traceId, m.ids.spanId, true));
        } catch {
          /* already sent / bad state */
        }
      }
      this.addEventListener("loadend", () => {
        finishHttpSpan(agent, m.ids, m.method, m.url, m.start, this.status, this.status === 0 ? "network error" : undefined);
        m.settle?.();
      });
    }
    return origSend.call(this, body);
  };
}
