#!/usr/bin/env bash
# GLASSPANE cross-browser smoke runner (console-exporter mode — no SigNoz required).
#
# Boots a throwaway Meridian instance, drives a real session in chromium + firefox +
# webkit, and asserts the SDK emits the expected spans / Web Vitals / error logs in each
# engine's console exporter. Self-contained and headless-fast (~30-60s total).
#
# The FULL live proof (OTLP → SigNoz, per-engine query-back, symbolication, beacon,
# privacy) is the same script with --otlp against a running stack:
#   python3 scripts/crossbrowser/smoke.py --engines chromium,firefox,webkit --otlp
#
# Requires: python3 playwright with firefox+webkit engines
#   (python3 -m playwright install firefox webkit).
# Skips cleanly (exit 0) if the engines aren't installed, so it never breaks CI on a
# machine that only has chromium.
set -euo pipefail
cd "$(dirname "$0")/../.."

ENGINES="${CB_ENGINES:-chromium,firefox,webkit}"
PORT="${CB_PORT:-3455}"

# Skip gracefully if firefox/webkit engines are absent.
if ! python3 - <<'PY' 2>/dev/null
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    for e in ("chromium", "firefox", "webkit"):
        getattr(p, e).executable_path  # raises if not installed
PY
then
  echo "[crossbrowser] firefox/webkit playwright engines not installed — skipping."
  echo "[crossbrowser] install with: python3 -m playwright install firefox webkit"
  exit 0
fi

echo "[crossbrowser] building SDK + demo…"
npm run build -w @glasspane/browser >/dev/null
npm run build -w demo-webshop >/dev/null

echo "[crossbrowser] booting Meridian on :$PORT…"
PORT="$PORT" node apps/demo-webshop/server.js >/tmp/cb-meridian.log 2>&1 &
DEMO_PID=$!
trap 'kill $DEMO_PID 2>/dev/null || true' EXIT
for i in $(seq 1 20); do
  curl -sf "http://localhost:$PORT/" >/dev/null 2>&1 && break
  sleep 0.5
done

echo "[crossbrowser] running console-mode assertions on: $ENGINES"
MERIDIAN_URL="http://localhost:$PORT" python3 scripts/crossbrowser/smoke.py --engines "$ENGINES"
