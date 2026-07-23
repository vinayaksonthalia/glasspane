import { describe, expect, it } from "vitest";
import { dntEnabled, scrubAttributes, scrubString, scrubUrl } from "../src/privacy";

describe("PII scrubber (NFR-3)", () => {
  it("redacts email addresses", () => {
    expect(scrubString("user jane.doe+x@example.co.uk failed")).not.toContain("jane.doe");
    expect(scrubString("a@b.io")).toBe("[redacted]");
  });

  it("redacts JWTs", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.SflKxwRJSMeKKF2QT4fwpM";
    expect(scrubString(`auth failed for ${jwt}`)).not.toContain("eyJhbGci");
  });

  it("redacts bearer tokens", () => {
    expect(scrubString("Authorization: Bearer abc123def456ghi")).not.toContain("abc123def456ghi");
  });

  it("redacts long digit runs (cards, phones)", () => {
    expect(scrubString("card 4111 1111 1111 1111 declined")).not.toContain("4111");
    expect(scrubString("call 555-123-4567")).not.toContain("4567");
  });

  it("keeps short numbers intact", () => {
    expect(scrubString("HTTP 404 on page 3")).toBe("HTTP 404 on page 3");
  });

  it("redacts sensitive query param values but keeps the URL shape", () => {
    const u = scrubUrl("https://x.io/cb?code=SECRET123&next=/home&token=tok_abc");
    expect(u).toContain("https://x.io/cb?code=[redacted]");
    expect(u).toContain("next=/home");
    expect(u).not.toContain("tok_abc");
  });

  it("scrubs all string attributes except the allowlist", () => {
    const out = scrubAttributes(
      { "exception.message": "mail me a@b.io", "page.route": "/order/:id", "custom.email": "a@b.io" },
      ["custom.email"],
    );
    expect(out["exception.message"]).toBe("mail me [redacted]");
    expect(out["custom.email"]).toBe("a@b.io"); // allowlisted → untouched
    expect(out["page.route"]).toBe("/order/:id");
  });

  it("drops undefined values and keeps non-strings", () => {
    const out = scrubAttributes({ a: undefined, n: 42, b: true }, []);
    expect(out).toEqual({ n: 42, b: true });
  });

  it("detects DNT variants", () => {
    expect(dntEnabled({ doNotTrack: "1" })).toBe(true);
    expect(dntEnabled({ doNotTrack: "yes" })).toBe(true);
    expect(dntEnabled({ doNotTrack: "0" })).toBe(false);
    expect(dntEnabled({ doNotTrack: null })).toBe(false);
  });
});
