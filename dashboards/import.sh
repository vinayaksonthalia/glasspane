#!/usr/bin/env bash
# Import GLASSPANE dashboards and alert rules into SigNoz.
#
# Usage:
#   export SIGNOZ_URL=https://your-signoz.example.com   # no trailing slash
#   export SIGNOZ_API_KEY=<api key>                     # Settings -> API Keys
#   export SIGNOZ_ALERT_CHANNEL=my-slack                # optional; see below
#   ./import.sh
#
# Alert rules ship with a GLASSPANE_ALERT_CHANNEL placeholder in their channels list
# (SigNoz v2 rules require >=1 notification channel). At import time it is replaced by:
#   1. $SIGNOZ_ALERT_CHANNEL if set, else
#   2. the first existing channel from GET /api/v1/channels, else
#   3. import fails with instructions (create a channel in Settings -> Alert Channels).
#
# The API key is sent only via the SIGNOZ-API-KEY header and is never echoed.

set -euo pipefail

: "${SIGNOZ_URL:?Set SIGNOZ_URL, e.g. https://your-signoz.example.com}"
: "${SIGNOZ_API_KEY:?Set SIGNOZ_API_KEY (SigNoz Settings -> API Keys)}"

SIGNOZ_URL="${SIGNOZ_URL%/}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

post() {
  local endpoint="$1" file="$2" label="${3:-}" http_code
  [[ -n "$label" ]] || label="$(basename "$file")"
  http_code=$(curl -sS -o /tmp/glasspane-import-resp.$$ -w '%{http_code}' \
    -X POST "${SIGNOZ_URL}${endpoint}" \
    -H "Content-Type: application/json" \
    -H "SIGNOZ-API-KEY: ${SIGNOZ_API_KEY}" \
    --data-binary "@${file}")
  if [[ "$http_code" =~ ^2 ]]; then
    echo "  OK   ($http_code) $label"
  else
    echo "  FAIL ($http_code) $label" >&2
    sed 's/^/         /' /tmp/glasspane-import-resp.$$ >&2 || true
    rm -f /tmp/glasspane-import-resp.$$
    return 1
  fi
  rm -f /tmp/glasspane-import-resp.$$
}

echo "Importing dashboards to ${SIGNOZ_URL}/api/v1/dashboards"
for f in "$DIR"/web-vitals.json "$DIR"/errors.json "$DIR"/sessions.json; do
  post "/api/v1/dashboards" "$f"
done

# Resolve the notification channel for the alert rules (placeholder → real channel).
CHANNEL="${SIGNOZ_ALERT_CHANNEL:-}"
if [[ -z "$CHANNEL" ]]; then
  CHANNEL=$(curl -sS "${SIGNOZ_URL}/api/v1/channels" \
    -H "SIGNOZ-API-KEY: ${SIGNOZ_API_KEY}" \
    | python3 -c 'import json,sys
try:
    d = json.load(sys.stdin)
    chans = d.get("data") or []
    print(chans[0]["name"] if chans else "")
except Exception:
    print("")' 2>/dev/null || true)
fi
if [[ -z "$CHANNEL" ]]; then
  echo "ERROR: no notification channel available for the alert rules." >&2
  echo "  SigNoz v2 rules need at least one channel. Either:" >&2
  echo "    - create one in the SigNoz UI (Settings -> Alert Channels), then re-run, or" >&2
  echo "    - export SIGNOZ_ALERT_CHANNEL=<existing channel name>" >&2
  exit 1
fi

echo "Seeding alert rules to ${SIGNOZ_URL}/api/v2/rules (channel: ${CHANNEL})"
for f in "$DIR"/alerts/*.json; do
  tmp="$(mktemp)"
  python3 - "$f" "$CHANNEL" >"$tmp" <<'PYEOF'
import json, sys
d = json.load(open(sys.argv[1]))
for t in d["condition"]["thresholds"]["spec"]:
    t["channels"] = [c if c != "GLASSPANE_ALERT_CHANNEL" else sys.argv[2] for c in t.get("channels", [])]
json.dump(d, sys.stdout)
PYEOF
  post "/api/v2/rules" "$tmp" "$(basename "$f")"
  rm -f "$tmp"
done

echo "Done. Rules notify channel '${CHANNEL}' — change per-rule channels any time in the SigNoz UI."
echo "(alerts/e6-demo/ holds the cross-project demo variant wired to the argus-webhook channel.)"
