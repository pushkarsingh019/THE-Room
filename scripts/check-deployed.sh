#!/bin/bash
# Runs the browser tests against the deployed release, reached the way the two of you reach it: over the private
# Tailscale address, with calls forced through the relay on this Mac.
#
# It uses a stand-in copy of the room (same release, same relay, its own empty data that is thrown away), on two
# temporary private addresses that are removed again at the end. The real room and its data are never touched.
#
#   scripts/check-deployed.sh            all suites
#   scripts/check-deployed.sh media      one suite (the name of a file in tests/e2e, without .test.mjs)
set -euo pipefail

HOME_DIR="$HOME/.local/share/room"
# shellcheck disable=SC1090
. "$HOME_DIR/config.env"
CHECK_PORT=${CHECK_PORT:-4487}
CHECK_ACT_PORT=$((CHECK_PORT + 1))
CHECK_HTTPS=${CHECK_HTTPS:-8447}
CHECK_ACT_HTTPS=${CHECK_ACT_HTTPS:-8448}
cd "$(dirname "$0")/.."

# Refuse overlapping or production ports (both HTTPS and local TCP ports)
if [ "$CHECK_HTTPS" = "$CHECK_ACT_HTTPS" ] || [ "$CHECK_HTTPS" = "$HTTPS_PORT" ] || [ "$CHECK_HTTPS" = "$HTTPS_ACT_PORT" ] || [ "$CHECK_ACT_HTTPS" = "$HTTPS_PORT" ] || [ "$CHECK_ACT_HTTPS" = "$HTTPS_ACT_PORT" ]; then
  echo "error: CHECK_HTTPS/CHECK_ACT_HTTPS must be distinct from each other and production ports." >&2
  exit 1
fi
if [ "$CHECK_PORT" = "$ROOM_PORT" ] || [ "$CHECK_PORT" = "$ROOM_ACT_PORT" ] || [ "$CHECK_ACT_PORT" = "$ROOM_PORT" ] || [ "$CHECK_ACT_PORT" = "$ROOM_ACT_PORT" ]; then
  echo "error: CHECK_PORT ($CHECK_PORT/$CHECK_ACT_PORT) overlaps production local ports ($ROOM_PORT/$ROOM_ACT_PORT)." >&2
  exit 1
fi
if command -v lsof >/dev/null 2>&1; then
  for lp in "$CHECK_PORT" "$CHECK_ACT_PORT"; do
    if lsof -nP -iTCP:"$lp" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "error: local port $lp is already in use. Set CHECK_PORT to a free pair." >&2
      exit 1
    fi
  done
fi

TS_STATUS="$(tailscale serve status 2>&1)" || {
  echo "error: failed to read tailscale serve status: $TS_STATUS" >&2
  exit 1
}
for p in "$CHECK_HTTPS" "$CHECK_ACT_HTTPS"; do
  # (not `echo ... | grep -q`: grep leaves at the first match, and with pipefail a taken port would then count as free)
  if grep -qE ":$p([[:space:]]|\(|$)" <<< "$TS_STATUS"; then
    echo "port $p is already in use by something else on this Mac. Set CHECK_HTTPS / CHECK_ACT_HTTPS to free ones." >&2
    exit 1
  fi
done

ADDED_MAIN=0
ADDED_ACT=0
route_matches() {
  local https_port="$1" local_port="$2"
  local status_json
  status_json="$(tailscale serve status --json 2>/dev/null)" || return 1
  printf '%s' "$status_json" | python3 -c '
import json, sys
https_port = sys.argv[1]
want_proxy = f"http://127.0.0.1:{sys.argv[2]}"
data = json.load(sys.stdin)
web = data.get("Web") or {}
for host_port, cfg in web.items():
    if host_port.endswith(f":{https_port}"):
        handlers = (cfg or {}).get("Handlers") or {}
        root = handlers.get("/") or {}
        if root.get("Proxy") == want_proxy:
            sys.exit(0)
sys.exit(1)
' "$https_port" "$local_port"
}
cleanup() {
  if [ "$ADDED_MAIN" -eq 1 ] && route_matches "$CHECK_HTTPS" "$CHECK_PORT"; then
    tailscale serve --https="$CHECK_HTTPS" off >/dev/null 2>&1 || true
  fi
  if [ "$ADDED_ACT" -eq 1 ] && route_matches "$CHECK_ACT_HTTPS" "$CHECK_ACT_PORT"; then
    tailscale serve --https="$CHECK_ACT_HTTPS" off >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

tailscale serve --bg --https="$CHECK_HTTPS" "http://127.0.0.1:$CHECK_PORT" >/dev/null
ADDED_MAIN=1
tailscale serve --bg --https="$CHECK_ACT_HTTPS" "http://127.0.0.1:$CHECK_ACT_PORT" >/dev/null
ADDED_ACT=1

export E2E_PORT="$CHECK_PORT" E2E_CWD="$HOME_DIR/current" ROOM_DIST="$HOME_DIR/current/dist"
export ROOM_URL="https://$TS_NAME:$CHECK_HTTPS" ROOM_ACT_URL="https://$TS_NAME:$CHECK_ACT_HTTPS"
export ROOM_TURN_SECRET="$TURN_SECRET" ROOM_STUN_URLS="${STUN_URLS:-}"
export ROOM_TURN_URLS="turn:$TS_IP:$TURN_PORT?transport=udp,turn:$TS_IP:$TURN_PORT?transport=tcp"

failed=0
for suite in ${1:-$(cd tests/e2e && ls *.test.mjs | sed "s/\.test\.mjs$//")}; do
  echo "== $suite, over $ROOM_URL"
  if grep -q "__callReport" "tests/e2e/$suite.test.mjs"; then # anything that is about the call goes through the relay
    E2E_QUERY="?relay" node --test "tests/e2e/$suite.test.mjs" || failed=1
  elif grep -q 'from "./line.mjs"' "tests/e2e/$suite.test.mjs"; then # breaks the line itself, which it can only do on this Mac
    env -u ROOM_URL -u ROOM_ACT_URL node --test "tests/e2e/$suite.test.mjs" || failed=1
  else
    node --test "tests/e2e/$suite.test.mjs" || failed=1
  fi
done
exit $failed
