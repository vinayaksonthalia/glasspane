/** W3C-compatible id generation. */

function randHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(a);
  } else {
    for (let i = 0; i < bytes; i++) a[i] = (Math.random() * 256) | 0;
  }
  let s = "";
  for (let i = 0; i < a.length; i++) s += a[i].toString(16).padStart(2, "0");
  return s;
}

export function newTraceId(): string {
  return randHex(16);
}

export function newSpanId(): string {
  return randHex(8);
}

export function newUuid(): string {
  const h = randHex(16).split("");
  h[12] = "4"; // version
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16); // variant
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** W3C traceparent header value. */
export function traceparent(traceId: string, spanId: string, sampled: boolean): string {
  return `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`;
}

/** ms epoch → OTLP unix nano string. */
export function toNanos(ms: number): string {
  return String(Math.round(ms)) + "000000";
}
