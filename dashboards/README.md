# GLASSPANE — SigNoz Dashboard & Alert Pack

Dashboards and alert rules for telemetry emitted by the `@glasspane/browser` RUM SDK.

The JSON matches the **SigNoz dashboard schema `version: "v5"`** — the same format used by
the official [SigNoz/dashboards](https://github.com/SigNoz/dashboards) repository as of
2025/2026 (verified against `web-vitals-monitoring/*.json` and `apm/apm-metrics.json` on
`main`). Alert rules use the **`schemaVersion: "v2alpha1"` PostableRule** format from
SigNoz `pkg/types/ruletypes` (the `queries[]` + `thresholds` + `evaluation` shape that the
current ruler actually evaluates — see SigNoz issue #10823 for why the older
`builderQueries` map format silently never fires).

## Contents

| File | What it shows |
| --- | --- |
| `web-vitals.json` | p75 LCP / INP / CLS / TTFB / FCP value panels and timeseries, p75 LCP by `page.route` (graph + table), good/needs-improvement/poor rating distribution for LCP & INP, and device.type / connection.type breakdowns. Panel descriptions carry the Google thresholds (LCP good ≤ 2500 ms, INP ≤ 200 ms, CLS ≤ 0.1, FCP ≤ 1800 ms, TTFB ≤ 800 ms). |
| `errors.json` | Top error groups (`error.group_id` + `exception.type`/`exception.message`), error count/rate over time (counter + logs), errors by `service.version` (release correlation), errors by `page.route`, symbolicated vs raw stacks (`stack.symbolicated`), affected sessions/users (`count_distinct(session.id)` / `count_distinct(user.pseudo_id)`), and a recent error-log list panel. |
| `sessions.json` | Session counts (both the `browser.sessions.count` counter and `count_distinct(session.id)` on spans), page popularity by `page.route` (`page.load` + `route.change` spans), avg/p95 `page.load` duration by route, rage clicks and dead clicks by route, and a list of recent `page.load` spans. |
| `alerts/inp-regression.json` | p75 INP > 500 ms for 10 minutes, grouped by `page.route` (critical). |
| `alerts/error-spike.json` | `browser.errors.count` per-minute increase > 10 for at least one point in a 5 m window (critical). |
| `alerts/web-vitals-lcp.json` | p75 LCP > 4000 ms for 10 minutes (warning). |

Every dashboard has a `$service.name` TEXTBOX variable (default `meridian-web`) that is
applied via `service.name = $service.name` filter expressions. Change the default in the
variable settings after import.

## Importing dashboards

**UI:** Dashboards → **New dashboard ▾ → Import JSON** → paste or upload the file →
Import. Each file has a fresh `uuid`, so importing again creates a duplicate rather than
overwriting.

**API:**

```sh
curl -X POST "$SIGNOZ_URL/api/v1/dashboards" \
  -H "Content-Type: application/json" \
  -H "SIGNOZ-API-KEY: $SIGNOZ_API_KEY" \
  -d @web-vitals.json
```

Or run the bundled script for everything at once:

```sh
export SIGNOZ_URL=https://your-signoz.example.com
export SIGNOZ_API_KEY=...   # Settings → API Keys (needs Editor/Admin role)
./import.sh
```

## Seeding alerts

```sh
curl -X POST "$SIGNOZ_URL/api/v1/rules" \
  -H "Content-Type: application/json" \
  -H "SIGNOZ-API-KEY: $SIGNOZ_API_KEY" \
  -d @alerts/inp-regression.json
```

`import.sh` does this for all three rules. The rules ship with a
`GLASSPANE_ALERT_CHANNEL` placeholder in their `channels` list (SigNoz v2 rules require
at least one notification channel). `import.sh` replaces it at import time with
`$SIGNOZ_ALERT_CHANNEL` if set, otherwise with your first existing channel from
`GET /api/v1/channels`, and refuses to import (with instructions) if you have none. If
you seed a rule with raw `curl` instead, replace the placeholder yourself or the rule
will reference a channel that does not exist.

`alerts/e6-demo/error-spike-argus.json` is the cross-project demo variant hardwired to
the `argus-webhook` channel (ARGUS investigates GLASSPANE's frontend
incident) — import it only on a machine where that channel exists.

## Honest notes on schema uncertainty

- **Histogram series naming.** The web-vitals panels/alerts query percentiles as
  `browser.web_vitals.lcp.bucket` (and rating counts as `browser.web_vitals.lcp.count`),
  mirroring how the official SigNoz web-vitals and APM dashboards address histogram
  metrics (`lcp.bucket`, `signoz_latency.bucket`). If your SigNoz build exposes the
  histogram under the plain metric name instead, drop the `.bucket` / `.count` suffix in
  the metric picker — the rest of each query is unchanged.
- **CLS p75.** CLS is a raw float histogram; `p75` on `cls.bucket` depends on your
  histogram bucket boundaries being fine-grained below 1.0. If the p75 looks quantized,
  switch the aggregation to `avg` on the plain `browser.web_vitals.cls` metric (that is
  what the official dashboard does).
- **`count_distinct` support.** Affected-sessions and sessions-over-time panels use the
  v5 aggregation expression `count_distinct(session.id)`, which the v5 query builder
  supports. On older v4-era builders this operator may need to be re-selected in the UI.
- **List panels** (`Recent error logs`, `Recent page.load spans`) rely on the
  `panelTypes: "list"` renderer plus widget-level `selectedLogFields` /
  `selectedTracesFields`; column selection may need a one-time tweak in the UI.
- **Alert format.** The alert JSONs deliberately use the new `v2alpha1` schema
  (`queries[]` array + `thresholds{kind:"basic"}` + `evaluation{kind:"rolling"}`),
  validated against `pkg/types/ruletypes/api_params_test.go` on SigNoz `main`. Very old
  SigNoz versions (pre-v5 query pipeline) would need the legacy
  `builderQueries`/`target`/`matchType` shape instead.
- **Threshold semantics.** `matchType: "2"` = "all the time" within the rolling
  `evalWindow` (used for the two "for 10 minutes" vitals rules); `matchType: "1"` =
  "at least once" (used for the error spike). `op: "1"` = value above target.
- Dashboards omit the optional cosmetic `image` field (base64 icon); everything else
  matches the official export field-for-field.
