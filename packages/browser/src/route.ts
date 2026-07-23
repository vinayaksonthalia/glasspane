/** Route templating: collapse high-cardinality path segments BEFORE they can become metric
 * labels (NFR-4): /order/123 → /order/:id, /user/9f8.../ → /user/:uuid. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]{8,}$/i;
const NUMERIC = /^\d+$/;
// segments that are mostly digits mixed with letters (e.g. "TX93k2df01") — ids in disguise
const IDISH = /^(?=(?:.*\d){4,})[A-Za-z0-9_-]{8,}$/;

export function templateRoute(path: string, custom: [RegExp, string][] = []): string {
  let p = path.split("?")[0].split("#")[0] || "/";
  for (const [re, repl] of custom) p = p.replace(re, repl);
  const segs = p.split("/").map((seg) => {
    if (!seg) return seg;
    if (NUMERIC.test(seg)) return ":id";
    if (UUID.test(seg)) return ":uuid";
    if (HEX.test(seg)) return ":hash";
    if (IDISH.test(seg)) return ":id";
    return seg;
  });
  return segs.join("/") || "/";
}

/** Low-cardinality device class from viewport + UA hints. */
export function deviceType(): string {
  try {
    const w = window.innerWidth || 1024;
    const ua = navigator.userAgent || "";
    if (/Mobi|Android.*Mobile|iPhone/.test(ua) || w < 768) return "mobile";
    if (/iPad|Tablet/.test(ua) || w < 1024) return "tablet";
    return "desktop";
  } catch {
    return "unknown";
  }
}

/** Low-cardinality connection class (effectiveType). */
export function connectionType(): string {
  try {
    const c = (navigator as { connection?: { effectiveType?: string } }).connection;
    return c?.effectiveType || "unknown";
  } catch {
    return "unknown";
  }
}
