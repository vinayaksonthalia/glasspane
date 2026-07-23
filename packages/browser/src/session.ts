import { newUuid } from "./ids";

const SESSION_KEY = "gp.session";
const UID_KEY = "gp.uid";
/** 30-minute idle rotation, per the OTel session spec draft. */
export const IDLE_MS = 30 * 60 * 1000;

interface StoredSession {
  id: string;
  startedAt: number;
  lastActivity: number;
  /** cumulative event count → per-session ceiling (NFR-6) */
  events: number;
  /** head sampling decision made once per session */
  sampled: boolean;
}

function safeStorage(kind: "session" | "local"): Storage | null {
  try {
    const s = kind === "session" ? window.sessionStorage : window.localStorage;
    s.setItem("gp.__t", "1");
    s.removeItem("gp.__t");
    return s;
  } catch {
    return null;
  }
}

export class SessionManager {
  private store: Storage | null;
  private mem: StoredSession | null = null;
  private uid: string;
  isNew = false;

  constructor(private sampleRate: number, private now: () => number = Date.now) {
    this.store = safeStorage("session");
    const local = safeStorage("local");
    let uid = local?.getItem(UID_KEY) || null;
    if (!uid) {
      uid = newUuid();
      local?.setItem(UID_KEY, uid);
    }
    this.uid = uid;
    this.current(); // materialize eagerly so isNew reflects page load
  }

  /** Anonymous, random, non-fingerprint user id (NFR-3). */
  get pseudoId(): string {
    return this.uid;
  }

  private load(): StoredSession | null {
    if (!this.store) return this.mem;
    try {
      const raw = this.store.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  }

  private save(s: StoredSession): void {
    this.mem = s;
    try {
      this.store?.setItem(SESSION_KEY, JSON.stringify(s));
    } catch {
      /* quota — in-memory copy still works */
    }
  }

  /** Returns the live session, rotating after 30 min idle. */
  current(): StoredSession {
    const now = this.now();
    let s = this.load();
    if (!s || now - s.lastActivity > IDLE_MS) {
      s = {
        id: newUuid(),
        startedAt: now,
        lastActivity: now,
        events: 0,
        sampled: Math.random() < this.sampleRate,
      };
      this.isNew = true;
      this.save(s);
    }
    return s;
  }

  get id(): string {
    return this.current().id;
  }

  get sampled(): boolean {
    return this.current().sampled;
  }

  /** Bump activity + event count. Returns false once the session ceiling is hit. */
  recordEvent(maxPerSession: number): boolean {
    const s = this.current();
    if (s.events >= maxPerSession) return false;
    s.events++;
    s.lastActivity = this.now();
    this.save(s);
    return true;
  }

  touch(): void {
    const s = this.current();
    s.lastActivity = this.now();
    this.save(s);
  }
}
