/** Rage & dead click detection (FR-10, P1) — the UX-frustration signals.
 *  - rage click: ≥3 clicks on the same target within 700 ms
 *  - dead click: a click that causes no DOM mutation and no network activity within 600 ms
 * Only tag names / ids / classes are captured — never text content or input values (NFR-3). */

import type { Agent } from "./agent";
import { newSpanId, newTraceId } from "./ids";

const RAGE_WINDOW_MS = 700;
const RAGE_COUNT = 3;
const DEAD_WAIT_MS = 600;
const SPAN_KIND_INTERNAL = 1;

function targetSelector(el: Element | null): string {
  if (!el) return "unknown";
  const tag = el.tagName.toLowerCase();
  const id = el.id ? "#" + el.id : "";
  const cls = el.classList && el.classList.length ? "." + el.classList[0] : "";
  return tag + id + cls;
}

export function initClickSignals(agent: Agent): void {
  if (typeof document === "undefined") return;

  let lastTarget: EventTarget | null = null;
  let clickTimes: number[] = [];
  let networkActivity = false;

  // cheap network-activity flag for dead-click detection — but the SDK's OWN flushes
  // must not count (a coincidental telemetry POST within 600 ms would mask a dead click)
  const isSdkUrl = (url: string) => {
    const { endpoint, logsEndpoint } = agent.cfg;
    return (!!endpoint && url.startsWith(endpoint)) || (!!logsEndpoint && url.startsWith(logsEndpoint));
  };
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (...args: Parameters<typeof fetch>) {
      try {
        const a0 = args[0] as string | URL | Request;
        const u = typeof a0 === "string" ? a0 : (a0 as Request).url || String(a0);
        if (!isSdkUrl(u)) networkActivity = true;
      } catch {
        networkActivity = true;
      }
      return origFetch.apply(window, args);
    };
  }

  const emit = (sel: string, kind: "rage" | "dead") => {
    const now = Date.now();
    agent.emitSpan({
      traceId: newTraceId(),
      spanId: newSpanId(),
      name: "user.interaction",
      kind: SPAN_KIND_INTERNAL,
      startMs: now,
      endMs: now,
      attrs: {
        "interaction.type": "click",
        "interaction.target": sel,
        "interaction.rage_click": kind === "rage",
        "interaction.dead_click": kind === "dead",
      },
    });
  };

  document.addEventListener(
    "click",
    (ev) => {
      const t = Date.now();
      const target = ev.target as Element | null;
      const sel = targetSelector(target);

      // --- rage detection
      if (ev.target === lastTarget) {
        clickTimes.push(t);
        clickTimes = clickTimes.filter((x) => t - x <= RAGE_WINDOW_MS);
        if (clickTimes.length === RAGE_COUNT) emit(sel, "rage"); // exactly once per burst
      } else {
        lastTarget = ev.target;
        clickTimes = [t];
      }

      // --- dead detection: watch for DOM mutation or network within the window
      let consequence = false;
      networkActivity = false;
      let mo: MutationObserver | null = null;
      try {
        mo = new MutationObserver(() => {
          consequence = true;
          mo?.disconnect();
        });
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      } catch {
        consequence = true; // can't observe → never report dead clicks
      }
      setTimeout(() => {
        mo?.disconnect();
        if (!consequence && !networkActivity) emit(sel, "dead");
      }, DEAD_WAIT_MS);
    },
    { capture: true, passive: true },
  );
}
