/** Web Vitals → OTLP histogram metrics (FR-2). Uses Google's `web-vitals` — the one
 * runtime dependency (~2 KB gz); re-implementing LCP/CLS/INP heuristics is all risk. */

import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from "web-vitals";
import type { Agent } from "./agent";

/** Histogram bucket bounds per vital, aligned to Google's good/needs-improvement/poor
 * thresholds so p75 panels and rating splits are meaningful. */
const BOUNDS: Record<string, number[]> = {
  LCP: [500, 1000, 1500, 2000, 2500, 3000, 4000, 6000, 8000, 12000],
  FCP: [400, 800, 1200, 1800, 2400, 3000, 4000, 6000],
  TTFB: [100, 200, 400, 800, 1200, 1800, 2500, 4000],
  INP: [50, 100, 200, 300, 500, 750, 1000, 2000],
  CLS: [0.02, 0.05, 0.1, 0.15, 0.25, 0.5, 1],
};

export function initVitals(agent: Agent): void {
  const report = (m: Metric) => {
    const name = "browser.web_vitals." + m.name.toLowerCase();
    const unit = m.name === "CLS" ? "1" : "ms";
    agent.emitHistogram(
      name,
      unit,
      m.value,
      { ...agent.metricAttrs(), "web_vital.rating": m.rating },
      BOUNDS[m.name],
    );
  };
  try {
    onLCP(report);
    onCLS(report);
    onINP(report);
    onTTFB(report);
    onFCP(report);
  } catch {
    // Non-browser / test environments without PerformanceObserver: vitals are simply absent.
  }
}
