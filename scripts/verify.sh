#!/usr/bin/env bash
# GLASSPANE verification: builds, tests, size gate, demo smoke. All offline.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf "\n\033[1m== %s ==\033[0m\n" "$1"; }

step "SDK: typecheck + build"
npm run typecheck -w @glasspane/browser
npm run build -w @glasspane/browser

step "SDK: unit tests"
npm run test -w @glasspane/browser

step "SDK: bundle size gate (<=15 KB gz)"
npm run size -w @glasspane/browser

step "CLI: tests"
npm run test -w @glasspane/cli

step "Session Timeline viewer: XSS-inertness + error-surface tests"
node --test apps/session-timeline/test/viewer-xss.test.mjs

step "Symbolicator: build + vet + golden tests"
# -o /dev/null: compile check without dropping a 9.7 MB binary into the tree (repo hygiene)
(cd services/symbolicator && go build -o /dev/null . && go vet ./... && go test ./...)

step "Dashboards: JSON validity"
for f in dashboards/*.json dashboards/alerts/*.json dashboards/alerts/e6-demo/*.json; do
  python3 -m json.tool "$f" >/dev/null && echo "ok $f"
done
bash -n dashboards/import.sh

step "Demo webshop: build + boot smoke"
npm run build -w demo-webshop
PORT=3411 node apps/demo-webshop/server.js &
DEMO_PID=$!
trap 'kill $DEMO_PID 2>/dev/null || true' EXIT
sleep 1
curl -sf http://localhost:3411/ | grep -q "Meridian"
curl -sf http://localhost:3411/api/products | grep -q "Neutrino"
curl -sf http://localhost:3411/glasspane.iife.js >/dev/null
curl -sf http://localhost:3411/dist/shop.min.js >/dev/null
kill $DEMO_PID

# Opt-in cross-browser smoke (chromium+firefox+webkit, console-exporter mode). NOT part
# of the default offline gate: it launches three real browser engines (needs
# `python3 -m playwright install firefox webkit`) and takes ~30-60s. The full live proof
# (OTLP → SigNoz per engine) is `python3 scripts/crossbrowser/smoke.py --otlp`.
# Enable with GLASSPANE_CROSSBROWSER=1. Evidence: assets/live-crossbrowser-verification.md.
if [ "${GLASSPANE_CROSSBROWSER:-0}" = "1" ]; then
  step "Cross-browser smoke (chromium + firefox + webkit, console mode)"
  bash scripts/crossbrowser/run.sh
fi

step "ALL GREEN"
