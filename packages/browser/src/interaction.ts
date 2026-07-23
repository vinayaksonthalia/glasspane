/** Interaction tracing — the demo's opening beat: a user's CLICK becomes the ROOT span of
 * the distributed trace. Any fetch/XHR started within the attach window after a click is
 * parented under a `user.click` span (same traceId), so the SigNoz waterfall reads:
 *   user.click #checkout → HTTP POST /api/checkout → meridian-api (backend) → work.
 *
 * Only clicks that actually cause network activity emit a span (quiet clicks are covered
 * by rage/dead-click detection in rage.ts) — zero noise, O(1) work per click. */

import type { Agent } from "./agent";
import { newSpanId, newTraceId } from "./ids";

const ATTACH_WINDOW_MS = 1000; // fetches starting within this window join the click trace
const MAX_INTERACTION_MS = 10000; // safety cap: emit even if a child fetch never settles

const SPAN_KIND_INTERNAL = 1;

interface Interaction {
  traceId: string;
  spanId: string;
  startMs: number;
  sel: string;
  pending: number;
  attached: number;
  lastEndMs: number;
  emitted: boolean;
  capTimer: ReturnType<typeof setTimeout> | null;
}

let current: Interaction | null = null;

function selector(el: Element | null): string {
  if (!el) return "unknown";
  const tag = el.tagName.toLowerCase();
  const id = el.id ? "#" + el.id : "";
  const cls = el.classList && el.classList.length ? "." + el.classList[0] : "";
  return tag + id + cls;
}

function emitIfDone(agent: Agent, it: Interaction, force = false): void {
  if (it.emitted) return;
  if (!force && it.pending > 0) return;
  if (it.attached === 0) return; // quiet click — no span
  it.emitted = true;
  if (it.capTimer) clearTimeout(it.capTimer);
  agent.emitSpan({
    traceId: it.traceId,
    spanId: it.spanId,
    name: "user.click",
    kind: SPAN_KIND_INTERNAL,
    startMs: it.startMs,
    endMs: Math.max(it.lastEndMs, it.startMs + 1),
    attrs: {
      "interaction.type": "click",
      "interaction.target": it.sel,
      "interaction.request_count": it.attached,
    },
  });
}

/** Called by fetch/XHR instrumentation. Returns trace context + a settle callback when a
 * click interaction is open for attachment; null → the request roots its own trace. */
export function attachToInteraction(agent: Agent): { traceId: string; parentSpanId: string; settle: () => void } | null {
  const it = current;
  if (!it || it.emitted) return null;
  const now = Date.now();
  if (now - it.startMs > ATTACH_WINDOW_MS && it.pending === 0) return null;
  it.pending++;
  it.attached++;
  return {
    traceId: it.traceId,
    parentSpanId: it.spanId,
    settle: () => {
      it.pending--;
      it.lastEndMs = Math.max(it.lastEndMs, Date.now());
      if (Date.now() - it.startMs >= ATTACH_WINDOW_MS || it.pending === 0) emitIfDone(agent, it);
    },
  };
}

export function initInteractionTracing(agent: Agent): void {
  if (typeof document === "undefined") return;
  document.addEventListener(
    "click",
    (ev) => {
      if (!agent.active) return;
      // finalize a previous interaction that never settled
      if (current && !current.emitted && current.attached > 0) emitIfDone(agent, current, true);
      const it: Interaction = {
        traceId: newTraceId(),
        spanId: newSpanId(),
        startMs: Date.now(),
        sel: selector(ev.target as Element | null),
        pending: 0,
        attached: 0,
        lastEndMs: Date.now(),
        emitted: false,
        capTimer: null,
      };
      it.capTimer = setTimeout(() => emitIfDone(agent, it, true), MAX_INTERACTION_MS);
      current = it;
    },
    { capture: true, passive: true },
  );
}

/** test hook */
export function _resetInteractions(): void {
  if (current?.capTimer) clearTimeout(current.capTimer);
  current = null;
}
