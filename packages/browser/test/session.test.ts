import { beforeEach, describe, expect, it } from "vitest";
import { IDLE_MS, SessionManager } from "../src/session";

describe("SessionManager", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("generates a session id and a stable pseudo user id", () => {
    const s = new SessionManager(1);
    expect(s.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.pseudoId).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.isNew).toBe(true);
  });

  it("resumes the same session within the idle window", () => {
    const a = new SessionManager(1);
    const id = a.id;
    const b = new SessionManager(1); // e.g. next page load, same tab
    expect(b.id).toBe(id);
  });

  it("rotates the session after 30 min idle", () => {
    let now = 1_000_000;
    const clock = () => now;
    const a = new SessionManager(1, clock);
    const id = a.id;
    now += IDLE_MS + 1;
    expect(a.id).not.toBe(id);
  });

  it("keeps the session on activity under the idle window", () => {
    let now = 1_000_000;
    const a = new SessionManager(1, () => now);
    const id = a.id;
    for (let i = 0; i < 5; i++) {
      now += IDLE_MS - 60_000;
      a.touch();
    }
    expect(a.id).toBe(id);
  });

  it("pseudo id survives session rotation (localStorage vs sessionStorage)", () => {
    let now = 1_000_000;
    const a = new SessionManager(1, () => now);
    const uid = a.pseudoId;
    now += IDLE_MS + 1;
    a.current();
    expect(a.pseudoId).toBe(uid);
  });

  it("enforces the per-session event ceiling", () => {
    const a = new SessionManager(1);
    expect(a.recordEvent(2)).toBe(true);
    expect(a.recordEvent(2)).toBe(true);
    expect(a.recordEvent(2)).toBe(false);
  });

  it("makes one sampling decision per session", () => {
    const a = new SessionManager(0); // sampleRate 0 → never sampled
    expect(a.sampled).toBe(false);
    const b = new SessionManager(1); // resumes the same stored session → keeps decision
    expect(b.sampled).toBe(false);
  });
});
