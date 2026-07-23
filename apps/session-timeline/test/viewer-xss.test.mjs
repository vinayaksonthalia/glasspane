// SECURITY regression test: the Session Timeline viewer renders
// telemetry-derived strings — log bodies, attribute values, stack traces, session ids —
// which are END-USER-CONTROLLED (any visitor of a monitored page can
// `throw new Error('<img onerror=…>')`). This test loads the real index.html in
// happy-dom, feeds it hostile query_range responses, and proves the markup renders
// INERT (as text), never as elements.
//
// Run: node --test apps/session-timeline/test/  (wired into scripts/verify.sh)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";

const IMG_PAYLOAD = `<img src=x onerror="window.__pwned=1">`;
const SCRIPT_PAYLOAD = `<script>window.__pwned=2</script>`;
const ATTR_PAYLOAD = `"><img src=x onerror="window.__pwned=3">`;

function queryRangeResponse(body) {
  const req = JSON.parse(body);
  const spec = req.compositeQuery.queries[0].spec;
  if (req.requestType === "scalar") {
    // recent-sessions group-by — include a hostile session id (used to be injected
    // into an inline onclick attribute)
    return { data: { data: { results: [{ data: [[`sess-${ATTR_PAYLOAD}`, 3]] }] } } };
  }
  if (spec.signal === "traces") {
    return { data: { data: { results: [{ rows: [
      { data: { name: "user.click", timestamp: new Date().toISOString(),
        trace_id: "t1", span_id: "s1", duration_nano: 1e6,
        "interaction.target": IMG_PAYLOAD, "user.pseudo_id": ATTR_PAYLOAD } },
      { data: { name: "page.load", timestamp: new Date().toISOString(),
        trace_id: "t2", span_id: "s2", duration_nano: 2e6,
        "page.route": SCRIPT_PAYLOAD } },
    ] }] } } };
  }
  // logs — hostile body + stack, symbolication UNRESOLVED (must not render green)
  return { data: { data: { results: [{ rows: [
    { data: { timestamp: Date.now() * 1e6, trace_id: "t3",
      body: `TypeError: boom ${IMG_PAYLOAD}`,
      attributes_string: {
        "exception.stacktrace": `at evil (${IMG_PAYLOAD})`,
        "exception.stacktrace.symbolicated": `at evil (${SCRIPT_PAYLOAD})`,
      },
      attributes_bool: { "stack.symbolicated": false },
      resources_string: {} } },
  ] }] } } };
}

async function bootViewer() {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const window = new Window({ url: "http://localhost:3399/" });
  window.fetch = async (url, opts) => {
    const path = String(url);
    if (path.includes("/config")) {
      return { ok: true, json: async () => ({ signozUrl: "http://localhost:8080" }) };
    }
    if (path.includes("/signoz/query_range")) {
      return { ok: true, json: async () => queryRangeResponse(opts.body) };
    }
    throw new Error("unexpected fetch " + path);
  };
  loadViewer(window, html);
  await new Promise((r) => setTimeout(r, 50)); // let the async /config + recent-sessions settle
  return window;
}

// happy-dom's HTML parser truncates inline <script> content at nested closing tags
// inside template literals, so load the markup and evaluate the real script separately.
function loadViewer(window, html) {
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  window.document.write(html.replace(m[0], ""));
  window.eval(m[1]);
}

test("hostile telemetry strings render as inert text, not elements", async () => {
  const window = await bootViewer();
  const { document } = window;

  document.getElementById("sid").value = "attacker-session";
  document.getElementById("load").click();
  await new Promise((r) => setTimeout(r, 100));

  // nothing executed
  assert.equal(window.__pwned, undefined, "an onerror/script payload executed — XSS");
  // no payload became a real element anywhere in the page
  assert.equal(document.querySelector("img"), null, "payload <img> became a live element");
  const scripts = [...document.querySelectorAll("script")].filter((s) => s.textContent.includes("__pwned"));
  assert.equal(scripts.length, 0, "payload <script> became a live element");

  // the strings are still VISIBLE (escaped), so analysts see the real error text
  const railText = document.getElementById("rail").textContent;
  assert.ok(railText.includes("TypeError: boom <img"), "log body not rendered as text");

  // detail card auto-selects the error; its stack must be present as text too
  const stackEl = document.querySelector(".stack");
  assert.ok(stackEl, "stack block missing");
  assert.ok(stackEl.textContent.includes("<script>"), "stack payload not rendered as text");

  // P1: severity colors sacred — stack.symbolicated=false must NOT get the green .sym class
  assert.ok(!stackEl.classList.contains("sym"), "unresolved symbolication rendered success-green");
  assert.ok(!document.querySelector(".sub")?.innerHTML.includes("symbolicated ✓"),
    "unresolved symbolication shows the ✓ badge");
});

test("hostile recent-session ids cannot break out of the link attribute", async () => {
  const window = await bootViewer();
  const { document } = window;
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(window.__pwned, undefined);
  assert.equal(document.querySelector("#recent img"), null, "recent-session id escaped its attribute");
  const link = document.querySelector("#recent a.recent-sid");
  assert.ok(link, "recent-session links missing from the empty state");
  assert.ok(link.dataset.sid.startsWith("sess-"), "session id lost");
});

test("recent-sessions query failure is surfaced, not swallowed (H2)", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const window = new Window({ url: "http://localhost:3399/" });
  window.fetch = async (url) => {
    const path = String(url);
    if (path.includes("/config")) return { ok: true, json: async () => ({ signozUrl: "x" }) };
    // simulate the live-reproduced ClickHouse OOM 500
    return { ok: false, status: 500, text: async () => "(total) memory limit exceeded" };
  };
  loadViewer(window, html);
  await new Promise((r) => setTimeout(r, 100));
  const recent = window.document.getElementById("recent").textContent;
  assert.ok(/couldn't load recent sessions \(HTTP 500\)/.test(recent),
    `expected a visible failure line, got: ${JSON.stringify(recent)}`);
  assert.ok(recent.includes("paste an id instead"));
});
