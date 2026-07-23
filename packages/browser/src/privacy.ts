/** PII scrubbing — ON by default (NFR-3). Input values are never captured anywhere in the
 * SDK (no code path reads input/textarea values); this module redacts what *is* captured:
 * URLs, error messages and free-text attributes. Allowlist model: allowlisted keys skip
 * redaction, everything else is scrubbed. */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// JWTs (eyJ...), bearer tokens, and generic long secrets after token-ish keys
const JWT = /eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}/g;
const BEARER = /\b[Bb]earer\s+[A-Za-z0-9._~+/=-]{8,}/g;
const TOKEN_PARAM = /([?&](?:token|key|api[_-]?key|secret|password|auth|code|access[_-]?token|session)=)[^&#\s]+/gi;
// long digit runs (cards, phones, SSNs) — 7+ digits allowing separators
const DIGITS = /\b(?:\d[ -]?){7,}\b/g;

const MASK = "[redacted]";

export function scrubString(s: string): string {
  if (!s) return s;
  return s
    .replace(JWT, MASK)
    .replace(BEARER, "Bearer " + MASK)
    .replace(TOKEN_PARAM, "$1" + MASK)
    .replace(EMAIL, MASK)
    .replace(DIGITS, MASK);
}

/** Scrub a URL: redact sensitive query param values + generic scrubbing of the rest. */
export function scrubUrl(url: string): string {
  return scrubString(url);
}

export type AttrValue = string | number | boolean;

/** SDK-generated identifiers are random UUIDs, never user data — exempt from scrubbing
 * (a digit-heavy UUID can otherwise trip the long-digit-run redaction and corrupt the id). */
const BUILTIN_ALLOW = ["session.id", "user.pseudo_id"];

/** Scrub every string attribute value except allowlisted keys. */
export function scrubAttributes(
  attrs: Record<string, AttrValue | undefined>,
  allowlist: string[],
): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined) continue;
    out[k] =
      typeof v === "string" && !allowlist.includes(k) && !BUILTIN_ALLOW.includes(k)
        ? scrubString(v)
        : v;
  }
  return out;
}

/** navigator.doNotTrack in its historical variants. */
export function dntEnabled(nav: { doNotTrack?: string | null } = navigator as never): boolean {
  const v = nav.doNotTrack ?? (window as { doNotTrack?: string }).doNotTrack;
  return v === "1" || v === "yes";
}
