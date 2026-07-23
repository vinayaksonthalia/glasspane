// Node 26 ships an experimental global `localStorage` that is undefined without
// --localstorage-file and shadows happy-dom's implementation. Install a plain
// in-memory Storage shim so tests behave like a real browser.
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  const shim = new MemStorage();
  Object.defineProperty(globalThis, name, { value: shim, configurable: true });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, name, { value: shim, configurable: true });
  }
}
