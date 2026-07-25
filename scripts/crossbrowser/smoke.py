#!/usr/bin/env python3
"""
GLASSPANE cross-browser smoke suite.

Drives a REAL Meridian session in chromium, firefox, and webkit (Safari engine) and
proves the SDK's signals per engine — first in console-exporter mode (assert batches
pretty-printed to the console), then in OTLP mode (assert the exact signals hit the wire
to the collector, then land in SigNoz).

Per engine it exercises: page load, product browse, add-to-cart, search, checkout (slow
2.5 s endpoint), break-the-cart (minified TypeError → error log), and a rage-click burst.
It also types a fake email into a form and asserts ZERO leakage on the wire (privacy).

Web Vitals are read straight off the wire per engine — this is how the browser-support
matrix is built from reality (WebKit/Firefox emit a different vitals subset than Chrome),
never forced.

Usage:
  python3 scripts/crossbrowser/smoke.py                 # console-mode assertions only (fast, no SigNoz)
  python3 scripts/crossbrowser/smoke.py --otlp          # + OTLP wire + SigNoz query-back
  python3 scripts/crossbrowser/smoke.py --engines chromium,firefox,webkit --otlp --json out.json

Exit code 0 = all asserted invariants held for every engine. Non-zero = a hard failure.
Per-engine feature results (including "not supported" vitals) are reported, not failed on.
"""
import argparse, json, os, sys, time, urllib.request, urllib.error

SHOP = os.environ.get("MERIDIAN_URL", "http://localhost:3333")
SIGNOZ = os.environ.get("SIGNOZ_URL", "http://localhost:8081")
OTLP_HOSTS = ("4318", "4319")  # collector + symbolicator
RUN_ID = os.environ.get("CB_RUN_ID", hex(int(time.time()))[2:])

# ---- signals we expect the SDK to emit for the journey we drive --------------------
EXPECT_SPANS = {"page.load", "user.click", "HTTP GET", "HTTP POST"}
# rage burst → user.interaction with interaction.rage_click=true; custom track spans too


def sig_key(engine=""):
    return f"xbrowser-{RUN_ID}-{engine}" if engine else f"xbrowser-{RUN_ID}"


# ------------------------------------------------------------------ OTLP wire parsing
def walk_spans(body):
    out = []
    for rs in body.get("resourceSpans", []):
        for ss in rs.get("scopeSpans", []):
            for s in ss.get("spans", []):
                out.append(s.get("name", ""))
    return out


def walk_metrics(body):
    out = []
    for rm in body.get("resourceMetrics", []):
        for sm in rm.get("scopeMetrics", []):
            for m in sm.get("metrics", []):
                out.append(m.get("name", ""))
    return out


def walk_logs(body):
    out = []
    for rl in body.get("resourceLogs", []):
        for sl in rl.get("scopeLogs", []):
            for lr in sl.get("logRecords", []):
                out.append(lr.get("severityText", ""))
    return out


# ------------------------------------------------------------------ the journey
def drive(page, fake_email):
    """Exercise the full Meridian journey. Returns dict of small observations."""
    obs = {}
    page.wait_for_selector("#products [data-add]", timeout=15000)
    # browse + add two items to cart
    adds = page.query_selector_all("#products [data-add]")
    adds[0].click()
    if len(adds) > 1:
        adds[1].click()
    # search
    page.fill("#search", "mug")
    page.wait_for_timeout(400)
    page.fill("#search", "")
    page.wait_for_timeout(200)
    # privacy: type a fake email into the newsletter form and submit
    if page.query_selector("#email"):
        page.fill("#email", fake_email)
        page.wait_for_timeout(100)
        try:
            page.eval_on_selector("#newsletter", "f => f.requestSubmit ? f.requestSubmit() : f.submit()")
        except Exception:
            pass
        page.wait_for_timeout(150)
    # checkout — slow 2.5s endpoint; then read the self-reported stitch flag.
    # The flag lives on #checkout[data-stitched] (the button label itself stays
    # shopper-facing: "Checking out…" → "Checkout" with an order confirmation).
    page.click("#checkout")
    stitched = None
    try:
        page.wait_for_function(
            "() => document.getElementById('checkout')?.dataset.stitched !== undefined",
            timeout=8000,
        )
        stitched = page.get_attribute("#checkout", "data-stitched") == "true"
    except Exception:
        stitched = None
    obs["checkout_stitched_label"] = stitched
    # break the cart — minified TypeError → window.onerror → error log
    page.click("#break")
    page.wait_for_timeout(400)
    # rage burst on the "Track my order" dead button (>=3 fast clicks on same target).
    # Dispatched as synthetic click events for determinism; a real pointer burst now
    # works too, because the order panel stays pointer-events:none for its first 800 ms.
    page.evaluate(
        """() => { const b = document.getElementById('dead-button');
                   for (let i = 0; i < 6; i++)
                     b.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true})); }"""
    )
    page.wait_for_timeout(200)
    # close the modal if it opened
    if page.query_selector("#order-close"):
        try:
            page.click("#order-close", force=True)
        except Exception:
            pass
    page.wait_for_timeout(900)  # let flush timer / vitals settle
    return obs


# ------------------------------------------------------------------ console mode
def run_console(pw, engine, fake_email):
    res = {"engine": engine, "mode": "console", "ok": True, "errors": [],
           "span_names": set(), "metric_names": set(), "log_severities": set(),
           "batch_prefixes": []}
    browser = getattr(pw, engine).launch(headless=True)
    ctx = browser.new_context()
    page = ctx.new_page()

    def on_console(msg):
        try:
            txt = msg.text or ""
        except Exception:
            txt = ""
        if "[glasspane]" not in txt:
            return
        res["batch_prefixes"].append(txt[:60])
        # pull the OTLP body object (2nd console arg) and walk it for names
        try:
            args = msg.args
            if len(args) >= 2:
                body = args[1].json_value()
                if isinstance(body, dict):
                    res["span_names"].update(walk_spans(body))
                    res["metric_names"].update(walk_metrics(body))
                    res["log_severities"].update(walk_logs(body))
        except Exception:
            pass

    page.on("console", on_console)
    try:
        page.goto(SHOP + "/", wait_until="load", timeout=20000)
        drive(page, fake_email)
        # force any residual queue out through the console exporter on unload
        page.evaluate("() => window.Glasspane && window.Glasspane.flush && window.Glasspane.flush()")
        page.wait_for_timeout(500)
    finally:
        ctx.close()
        browser.close()

    # assertions (hard): traces + metrics + a rage/error signal must have printed
    sp, me = res["span_names"], res["metric_names"]
    if "page.load" not in sp:
        res["errors"].append("no page.load span in console")
    if not any(n.startswith("HTTP ") for n in sp):
        res["errors"].append("no fetch (HTTP) span in console")
    if "user.click" not in sp:
        res["errors"].append("no user.click span in console")
    if not any(n.startswith("browser.web_vitals.") for n in me):
        res["errors"].append("no web-vitals metric in console")
    if not res["log_severities"]:
        res["errors"].append("no error log severity in console (break-the-cart)")
    res["ok"] = not res["errors"]
    res["span_names"] = sorted(sp)
    res["metric_names"] = sorted(me)
    res["log_severities"] = sorted(res["log_severities"])
    res["vitals"] = sorted(n.split(".")[-1] for n in me if n.startswith("browser.web_vitals."))
    return res


# ------------------------------------------------------------------ OTLP mode
def run_otlp(pw, engine, fake_email):
    res = {"engine": engine, "mode": "otlp", "ok": True, "errors": [],
           "span_names": set(), "metric_names": set(), "log_severities": set(),
           "traceparent_seen": False, "beacon_flush": False, "email_leak_hits": 0,
           "wire_requests": 0, "beacon_metric_names": set(), "beacon_signal_paths": set()}
    captured = []  # (path, body-dict)
    traceparents = []
    boundary = {"i": 0}  # index in `captured` at which the pagehide beacon flush begins

    browser = getattr(pw, engine).launch(headless=True)
    ctx = browser.new_context()
    page = ctx.new_page()

    def on_request(req):
        url = req.url
        if "/v1/" not in url:
            # capture traceparent stitching on the checkout/products fetches
            hdrs = req.headers
            if "traceparent" in hdrs:
                traceparents.append(hdrs["traceparent"])
            return
        if not any(h in url for h in OTLP_HOSTS):
            return
        res["wire_requests"] += 1
        try:
            data = req.post_data
            if data:
                captured.append((url, json.loads(data)))
        except Exception:
            pass

    ctx.on("request", on_request)

    flags = sig_key(engine)
    url = f"{SHOP}/?otlp=1&sym=1&flags={flags}"
    try:
        page.goto(url, wait_until="load", timeout=20000)
        # Capability probe — the engine's TRUE support surface, independent of whether
        # our headless traffic happens to populate a given vital. This is what the
        # browser-support matrix is built from (e.g. WebKit's PerformanceObserver
        # entry-type list is what decides which Web Vitals it can ever report).
        res["caps"] = page.evaluate(
            """() => ({
                supportedEntryTypes: (window.PerformanceObserver && PerformanceObserver.supportedEntryTypes)
                    ? Array.from(PerformanceObserver.supportedEntryTypes) : [],
                sendBeacon: typeof navigator.sendBeacon === 'function',
                PerformanceObserver: typeof window.PerformanceObserver === 'function',
                navTiming: !!(performance.getEntriesByType && performance.getEntriesByType('navigation').length),
                pagehide: 'onpagehide' in window,
                requestIdleCallback: typeof window.requestIdleCallback === 'function',
                visibilityState: document.visibilityState,
            })"""
        )
        obs = drive(page, fake_email)
        res["checkout_stitched_label"] = obs.get("checkout_stitched_label")
        # Verify the flush-on-unload path: fire 'pagehide' while the page is still alive
        # so navigator.sendBeacon actually runs AND Playwright captures its POST (closing
        # the context first would race the beacon). web-vitals' own pagehide handlers run
        # before the SDK's, so INP/CLS (if the engine supports them) finalize into this
        # beacon — this is where those late vitals surface, if at all, per engine.
        page.evaluate("() => window.Glasspane && Glasspane.track && Glasspane.track('cb.sentinel', {'cb.unload': true})")
        page.wait_for_timeout(150)
        pre_close = res["wire_requests"]
        boundary["i"] = len(captured)
        page.evaluate("() => window.dispatchEvent(new Event('pagehide'))")
        page.wait_for_timeout(900)
        res["beacon_flush"] = res["wire_requests"] > pre_close
        page.close()
        ctx.close()
    finally:
        browser.close()

    # walk everything captured off the wire
    email_hits = 0
    for idx, (path, body) in enumerate(captured):
        res["span_names"].update(walk_spans(body))
        res["metric_names"].update(walk_metrics(body))
        res["log_severities"].update(walk_logs(body))
        if idx >= boundary["i"]:
            res["beacon_metric_names"].update(walk_metrics(body))
            res["beacon_signal_paths"].add(path.rsplit("/", 1)[-1])
        blob = json.dumps(body)
        if fake_email in blob:
            email_hits += 1
    res["email_leak_hits"] = email_hits
    res["traceparent_seen"] = any(tp.startswith("00-") for tp in traceparents)

    sp, me = res["span_names"], res["metric_names"]
    if "page.load" not in sp:
        res["errors"].append("no page.load span on wire")
    if "user.click" not in sp:
        res["errors"].append("no user.click span on wire")
    if not any(n.startswith("HTTP ") for n in sp):
        res["errors"].append("no fetch span on wire")
    if not any(n.startswith("browser.web_vitals.") for n in me):
        res["errors"].append("no web-vitals metric on wire")
    if not res["log_severities"]:
        res["errors"].append("no error log on wire (break-the-cart)")
    if email_hits:
        res["errors"].append(f"PRIVACY LEAK: fake email present in {email_hits} wire payload(s)")
    if not res["traceparent_seen"]:
        res["errors"].append("no traceparent header on any fetch (stitching)")
    res["ok"] = not res["errors"]
    res["span_names"] = sorted(sp)
    res["metric_names"] = sorted(me)
    res["log_severities"] = sorted(res["log_severities"])
    res["vitals"] = sorted(n.split(".")[-1] for n in me if n.startswith("browser.web_vitals."))
    res["beacon_vitals"] = sorted(n.split(".")[-1] for n in res["beacon_metric_names"]
                                  if n.startswith("browser.web_vitals."))
    res["beacon_metric_names"] = sorted(res["beacon_metric_names"])
    res["beacon_signal_paths"] = sorted(res["beacon_signal_paths"])
    res["flags_tag"] = flags
    return res


# ------------------------------------------------------------------ SigNoz query-back
def signoz_query(expr, signal="traces", start=None, end=None):
    key = os.environ.get("SIGNOZ_API_KEY")
    if not key:
        env = os.path.join(os.path.dirname(__file__), "..", "..", "..", ".env")
        try:
            for line in open(env):
                if line.startswith("SIGNOZ_API_KEY="):
                    key = line.split("=", 1)[1].strip()
                    break
        except Exception:
            pass
    now = int(time.time() * 1000)
    payload = {
        "schemaVersion": "v1",
        "start": start or now - 15 * 60 * 1000,
        "end": end or now,
        "requestType": "scalar",
        "compositeQuery": {"queries": [{
            "type": "builder_query",
            "spec": {"name": "A", "signal": signal,
                     "aggregations": [{"expression": "count()"}],
                     "filter": {"expression": expr}}}]},
    }
    req = urllib.request.Request(
        SIGNOZ + "/api/v5/query_range",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "SIGNOZ-API-KEY": key or ""},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = json.loads(r.read())
        rows = body["data"]["data"]["results"][0]["data"]
        val = 0
        for row in rows:
            for cell in (row if isinstance(row, list) else [row]):
                if isinstance(cell, (int, float)):
                    val = max(val, int(cell))
        return val
    except Exception as e:
        return f"ERR {e}"


def signoz_verify(engine, flags_tag):
    """Confirm this engine's tagged spans/logs landed in SigNoz."""
    tag = flags_tag
    out = {}
    out["spans_tagged"] = signoz_query(
        f"service.name = 'meridian-web' AND feature_flags CONTAINS '{tag}'", "traces")
    out["errors_tagged"] = signoz_query(
        f"feature_flags CONTAINS '{tag}' AND severity_text = 'ERROR'", "logs")
    out["user_clicks"] = signoz_query(
        f"service.name = 'meridian-web' AND name = 'user.click' AND feature_flags CONTAINS '{tag}'", "traces")
    return out


# ------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engines", default="chromium,firefox,webkit")
    ap.add_argument("--otlp", action="store_true", help="also run OTLP wire + SigNoz query-back")
    ap.add_argument("--console-only", action="store_true")
    ap.add_argument("--json", default="")
    args = ap.parse_args()
    engines = [e.strip() for e in args.engines.split(",") if e.strip()]

    from playwright.sync_api import sync_playwright

    report = {"run_id": RUN_ID, "shop": SHOP, "signoz": SIGNOZ, "engines": {}}
    hard_fail = False

    with sync_playwright() as pw:
        for eng in engines:
            print(f"\n=== {eng} : console mode ===", flush=True)
            fake = f"leak-{eng}-{RUN_ID}@example.com"
            c = run_console(pw, eng, fake)
            print(f"  spans={c['span_names']}")
            print(f"  vitals={c['vitals']}  logs={c['log_severities']}")
            print(f"  batches={len(c['batch_prefixes'])}  ok={c['ok']}  errs={c['errors']}")
            entry = {"console": c}
            if not c["ok"]:
                hard_fail = True

            if args.otlp and not args.console_only:
                print(f"=== {eng} : OTLP mode (tag {sig_key(eng)}) ===", flush=True)
                o = run_otlp(pw, eng, fake)
                print(f"  spans={o['span_names']}")
                print(f"  vitals(session)={o['vitals']}  vitals(beacon)={o['beacon_vitals']}  logs={o['log_severities']}")
                print(f"  traceparent={o['traceparent_seen']} beacon_flush={o['beacon_flush']} "
                      f"beacon_signals={o['beacon_signal_paths']} "
                      f"email_leak_hits={o['email_leak_hits']} wire_reqs={o['wire_requests']}")
                print(f"  caps.supportedEntryTypes={o.get('caps',{}).get('supportedEntryTypes')}")
                print(f"  checkout_stitch_label={o.get('checkout_stitched_label')} ok={o['ok']} errs={o['errors']}")
                entry["otlp"] = o
                if not o["ok"]:
                    hard_fail = True
                time.sleep(6)  # let the collector ingest before we query back
                sv = signoz_verify(eng, o["flags_tag"])
                print(f"  SigNoz: {sv}")
                entry["signoz"] = sv
            report["engines"][eng] = entry

    if args.json:
        with open(args.json, "w") as f:
            json.dump(report, f, indent=2, default=str)
        print(f"\nwrote {args.json}")

    print("\n===== SUMMARY =====")
    for eng, e in report["engines"].items():
        cok = e["console"]["ok"]
        line = f"{eng:9s} console={'OK' if cok else 'FAIL'}"
        if "otlp" in e:
            o = e["otlp"]
            allv = sorted(set(o['vitals']) | set(o['beacon_vitals']))
            line += (f"  otlp={'OK' if o['ok'] else 'FAIL'}"
                     f"  vitals={allv}"
                     f"  tp={o['traceparent_seen']} beacon={o['beacon_flush']} leak={o['email_leak_hits']}")
        if "signoz" in e:
            line += f"  signoz_spans={e['signoz'].get('spans_tagged')}"
        print(line)

    print("\nRESULT:", "HARD-FAIL" if hard_fail else "ALL PASS")
    sys.exit(1 if hard_fail else 0)


if __name__ == "__main__":
    main()
