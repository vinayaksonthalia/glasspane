/** SPA route-change spans via History API hooks (FR-9, P1). Keeps agent.currentRoute
 * fresh so vitals/errors/spans are attributed to the route the user is actually on. */

import type { Agent } from "./agent";
import { newSpanId, newTraceId } from "./ids";
import { scrubUrl } from "./privacy";

const SPAN_KIND_INTERNAL = 1;

export function initSpaRoutes(agent: Agent): void {
  if (typeof history === "undefined") return;

  const onChange = () => {
    const from = agent.currentRoute;
    const to = agent.route(location.pathname);
    if (to === from) return;
    agent.currentRoute = to;
    const now = Date.now();
    agent.emitSpan({
      traceId: newTraceId(),
      spanId: newSpanId(),
      name: "route.change",
      kind: SPAN_KIND_INTERNAL,
      startMs: now,
      endMs: now,
      attrs: {
        "page.route.previous": from,
        "page.route": to,
        "page.url": scrubUrl(location.href),
      },
    });
  };

  for (const m of ["pushState", "replaceState"] as const) {
    const orig = history[m];
    history[m] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const r = orig.apply(this, args);
      onChange();
      return r;
    };
  }
  addEventListener("popstate", onChange);
  addEventListener("hashchange", onChange);
}
