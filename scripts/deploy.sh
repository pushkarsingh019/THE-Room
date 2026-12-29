#!/bin/bash
# Puts the room on this Mac and keeps it running:
#   - builds a fresh copy into ~/.local/share/room/releases/<build>
#   - runs it (and the call relay) as background services that start at login
#   - makes it reachable over Tailscale, at two HTTPS ports of this machine's Tailscale name
# On Linux it does the same with Docker: from here on that is scripts/deploy-linux.sh.
#
# Safe to run again: the room's data and settings are kept, and existing Tailscale entries are not touched.
#   bash scripts/deploy.sh            deploy (or update) and start
#   bash scripts/deploy.sh status     show what is running, and where
#   bash scripts/deploy.sh links      each person's private link (whoever has one comes in as that person)
#                                     (`links new Ana` makes Ana another one; the old one then opens nothing)
#   bash scripts/deploy.sh asks       what they asked for while decorating that still has to be built
#                                     (`asks built 2` takes the second one off the list)
[ "$(uname)" = Darwin ] || exec bash "$(dirname "$0")/deploy-linux.sh" "$@"
set -Eeuo pipefail

cannot() {
  echo "error: $1" >&2
  exit 1
}
# (a word it does not know is a question, and not a wish to have a room put on this Mac)
case "${1:-}" in
  "" | status | links | asks) ;;
  *)
    sed -n '/^#   bash/,/^[^#]/ s/^#  //p' "$0" >&2
    exit 2
    ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="$HOME/.local/share/room"
DATA="$HOME_DIR/data"
LOGS="$HOME/Library/Logs/room"
CONF="$HOME_DIR/config.env"
AGENTS="$HOME/Library/LaunchAgents"
ROOM_LABEL="com.pushkar.room"
TURN_LABEL="com.pushkar.room-relay"
# (a terminal that was open before Bun or coturn was installed does not know yet where they are: the usual places come last)
PATH="$PATH:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin"
BUN="$(command -v bun || true)"
TURNSERVER="$(command -v turnserver || true)"
UID_NUM="$(id -u)"
. "$ROOT/scripts/tailscale.sh"

needs_bun() {
  [ -n "$BUN" ] || cannot "Bun is not installed. The room is built with it, and runs on it. Install it from https://bun.sh, and run this again."
  "$BUN" -e 'process.exit(Bun.semver.satisfies(Bun.version, ">=1.3.14") ? 0 : 1)' 2>/dev/null ||
    cannot "this Bun is $("$BUN" --version), and the room needs 1.3.14 or newer. Bring it up to date (bun upgrade, or brew upgrade bun), and run this again."
}

service_state() {
  launchctl print "gui/$UID_NUM/$1" 2>/dev/null | awk '/state =/ && !s {s=$3} END {print s ? s : "not loaded"}'
}

# What answers at this address: health <address> <seconds>
health() {
  local said
  said="$(curl -fsS -m "$2" "$1/healthz" 2>/dev/null)" || { echo "no answer"; return 1; }
  [ "$said" = ok ] || { echo "something answers there, but it is not the room"; return 1; }
  echo ok
}

# Why the room is not to be reached over Tailscale, as far as this Mac can tell: why_not <what it says on the Mac itself>
why_not() {
  local fault
  fault="$(tailscale_fault "$TS_NAME" "Put the new name into $CONF, after TS_NAME= and TURN_HOST=, and run bash scripts/deploy.sh.")"
  if [ "$1" != ok ]; then
    echo "The room itself is not running on this Mac. To start it: bash scripts/deploy.sh (what it said last is in $LOGS/room.log)"
  elif [ -n "$fault" ]; then
    echo "$fault"
  elif ! serving "$HTTPS_PORT"; then
    echo "Tailscale does not lead to the room on this Mac any more. To put that right: bash scripts/deploy.sh"
  elif ! serving "$HTTPS_PORT" "$ROOM_PORT"; then
    echo "Tailscale leads that port to something else on this Mac (tailscale serve status shows it). Give the room another one, after HTTPS_PORT= in $CONF, and run bash scripts/deploy.sh. Your links have the new one in them then."
  else
    echo "If it was only just set up, its certificate may still be on the way: look again in a minute."
  fi
}

# A Mac that goes to sleep takes the room with it
sleeps() {
  local after
  after="$(pmset -g custom 2>/dev/null | awk '/^AC Power/ {ac = 1} ac && $1 == "sleep" {print $2; exit}')" || true
  [ "${after:-0}" != 0 ] || return 0
  echo "note: this Mac goes to sleep when nobody has touched it for a while, and the room is away until it wakes. To keep it up:"
  echo "      System Settings, Energy, \"Prevent automatic sleeping when the display is off\". (On a laptop: Battery, Options,"
  echo "      \"Prevent automatic sleeping on power adapter when the display is off\"; and it has to stay plugged in and open.)"
}

status() {
  if [ ! -f "$CONF" ]; then
    echo "there is no room on this Mac yet (no $CONF). To put one there: bash scripts/deploy.sh"
    return 1
  fi
  # shellcheck disable=SC1090
  source "$CONF"
  local room_url="https://$TS_NAME:$HTTPS_PORT"
  local act_url="https://$TS_NAME:$HTTPS_ACT_PORT"
  local ok=0
  local local_health act_health ts_health ts_ip relay
  local_health="$(health "http://127.0.0.1:$ROOM_PORT" 3)" || ok=1
  act_health="$(health "http://127.0.0.1:$ROOM_ACT_PORT" 3)" || ok=1
  ts_health="$(health "$room_url" 6)" || ok=1
  echo "room service:   $(service_state "$ROOM_LABEL")"
  if [ -n "$TURNSERVER" ]; then
    relay="$(service_state "$TURN_LABEL")" || true
    echo "relay service:  $relay (port $TURN_PORT)"
    [ "$relay" = running ] || { ok=1 && echo "                Some calls need it. To start it: bash scripts/deploy.sh (what it said last is in $LOGS/relay.log)"; }
  else
    echo "relay service:  none. Between some networks no call will come about without it: brew install coturn, and deploy again"
  fi
  echo "local health:   $local_health (activity: $act_health)"
  echo "over Tailscale: $ts_health"
  [ "$ts_health" = ok ] || echo "                $(why_not "$local_health")"
  # (somebody took this Mac out of Tailscale and put it in again: the relay would wait for its old address for good)
  ts_ip="$(tailscale ip -4 2>/dev/null | head -1)" || true
  [ -z "$ts_ip" ] || [ "$ts_ip" = "$TS_IP" ] || echo "note: this Mac's Tailscale address is $ts_ip now, and config.env still says $TS_IP: put the new one there, after TS_IP=, and deploy again"
  echo "address:        $room_url (activity: $act_url)"
  echo "data:           $DATA"
  echo "logs:           $LOGS"
  if grep -q '^http' "$DATA/setup-link.txt" 2>/dev/null; then
    echo "set it up:      $(cat "$DATA/setup-link.txt")"
  else
    echo "private links:  bash scripts/deploy.sh links"
  fi
  key_note
  sleeps
  return $ok
}

# Handle `links`, `asks` and `status` BEFORE creating directories or config.env. Reading them changes nothing.
if [ "${1:-}" = "links" ] || [ "${1:-}" = "asks" ]; then
  if [ ! -f "$CONF" ]; then
    echo "there is no room on this Mac yet (no $CONF). To put one there: bash scripts/deploy.sh"
    exit 1
  fi
  needs_bun
  # A release from before there was such a word would take it for another, or start a second room instead.
  if [ "$1" = "asks" ] && [ ! -f "$HOME_DIR/current/src/server/asks-list.ts" ]; then
    echo "the release that is running keeps no such list yet"
    exit 1
  fi
  if [ "${2:-}" = "new" ] && [ ! -f "$HOME_DIR/current/src/server/links.ts" ]; then
    echo "the release that is running cannot do that yet. First: bash scripts/deploy.sh"
    exit 1
  fi
  # shellcheck disable=SC1090
  source "$CONF"
  ROOM_DATA="$DATA" ROOM_URL="https://$TS_NAME:$HTTPS_PORT" "$BUN" "$HOME_DIR/current/src/server/main.ts" "$@"
  exit $?
fi
if [ "${1:-}" = "status" ]; then
  status
  exit $?
fi

needs_bun
# ---- until a room has come up here once: what it needs, looked at before anything is touched
if [ ! -L "$HOME_DIR/current" ]; then
  [ "$UID_NUM" -ne 0 ] || cannot "run this as yourself, without sudo: the room is yours, and starts when you log in."
  launchctl print "gui/$UID_NUM" >/dev/null 2>&1 ||
    cannot "you are not logged in at this Mac's own screen, and only then does macOS keep such programs running. Log in there, and run this again.
(For a Mac without a screen: System Settings, Users & Groups, log in automatically.)"
  tailscale_ready
fi

mkdir -p "$HOME_DIR/releases" "$DATA" "$LOGS" "$AGENTS"
chmod 700 "$HOME_DIR"

# ---- settings: made once, then kept -------------------------------------------------------
if [ ! -f "$CONF" ]; then
  # (a port that something else on this Mac has already is left to it)
  taken="$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null)" || true
  free() {
    local port="$1"
    while grep -q ":$port (LISTEN)" <<< "$taken" || serving "$port"; do port=$((port + 100)); done
    echo "$port"
  }
  cat > "$CONF" <<EOF
# Settings for the room. Edit and run scripts/deploy.sh again to apply.
ROOM_PORT=$(free 4477)
ROOM_ACT_PORT=$(free 4478)
HTTPS_PORT=$(free 8445)
HTTPS_ACT_PORT=$(free 8446)
TS_NAME=$TS_NAME
TS_IP=$TS_IP
TURN_PORT=$(free 3478)
# (by its name: in the other person's own network this Mac may have another number)
TURN_HOST=$TS_NAME
TURN_SECRET=$(openssl rand -hex 24)
# Lets two devices find a direct path to each other across the internet. Leave empty to always go through this Mac.
STUN_URLS=stun:stun.cloudflare.com:3478
# How often in a day the two of you, together, may ask for something in words while decorating (docs/asking.md)
ASKS_A_DAY=40
EOF
  chmod 600 "$CONF"
elif [ ! -L "$HOME_DIR/current" ]; then
  # (whoever was told to give this Mac another name has stopped in the middle, and it goes by the new one)
  sed -e "s/^TS_NAME=.*/TS_NAME=$TS_NAME/" -e "s/^TURN_HOST=.*/TURN_HOST=$TS_NAME/" -e "s/^TS_IP=.*/TS_IP=$TS_IP/" "$CONF" > "$CONF.new"
  chmod 600 "$CONF.new"
  mv "$CONF.new" "$CONF"
fi
# shellcheck disable=SC1090
source "$CONF"
ROOM_URL="https://$TS_NAME:$HTTPS_PORT"
ROOM_ACT_URL="https://$TS_NAME:$HTTPS_ACT_PORT"
# These go to the service only when config.env has them (an older one has none), and only from there: what happens to be set
# in the shell this runs in does not count.
MORE_ENV=""
for pair in ROOM_ASKS_A_DAY:ASKS_A_DAY ROOM_HELPER_MODEL:HELPER_MODEL ROOM_HELPER_EFFORT:HELPER_EFFORT \
  ROOM_MAP_TILES:MAP_TILES ROOM_MAP_FINDER:MAP_FINDER ROOM_MAP_CREDIT:MAP_CREDIT; do
  value="$(env -i /bin/bash -c 'source "$1"; printf %s "${!2:-}"' _ "$CONF" "${pair#*:}" | sed 's/&/\&amp;/g; s/</\&lt;/g')"
  [ -z "$value" ] || MORE_ENV="$MORE_ENV
    <key>${pair%%:*}</key><string>$value</string>"
done
# (a Mac that can have no record player is not told of one: a new room then begins without, and not with one that never plays)
MUSIC_APP="$HOME_DIR/Room Records.app"
[ -d "$MUSIC_APP" ] || bash "$ROOT/scripts/records.sh" able || MUSIC_APP=""
RELAY_ONLY=0
if [ -z "${STUN_URLS:-}" ]; then
  RELAY_ONLY=1
  if [ -z "$TURNSERVER" ]; then
    echo "error: STUN_URLS is empty (relay-only mode), but coturn (turnserver) is not installed." >&2
    exit 1
  fi
fi

# ---- build a release ----------------------------------------------------------------------
cd "$ROOT"
[ -d node_modules ] || echo "fetching what the room is built from (about 430 MB) ..."
"$BUN" install --frozen-lockfile >/dev/null
STAMP="$(date +%Y%m%dT%H%M%S)"
REL="$HOME_DIR/releases/$STAMP"
mkdir -p "$REL/src"
ROOM_OUT="$REL/dist" "$BUN" scripts/build.ts
BUILD_ID="$(tr -d '[:space:]' < "$REL/dist/build.txt")"
cp -R src/server src/shared "$REL/src/"
cp package.json "$REL/"

PREV_REL=""
if [ -L "$HOME_DIR/current" ]; then
  PREV_REL="$(readlink "$HOME_DIR/current")"
fi
PREV_ROOM_PLIST=""
PREV_TURN_PLIST=""
PREV_TURN_CONF=""
PREV_ROOM_PORT="$ROOM_PORT"
PREV_ROOM_ACT_PORT="$ROOM_ACT_PORT"
if [ -f "$AGENTS/$ROOM_LABEL.plist" ]; then
  PREV_ROOM_PLIST="$(mktemp)"
  cp "$AGENTS/$ROOM_LABEL.plist" "$PREV_ROOM_PLIST"
  # Read previous service ports from the backed-up plist so rollback health checks match the prior service config
  prev_p="$(plutil -extract EnvironmentVariables.ROOM_PORT raw "$PREV_ROOM_PLIST" 2>/dev/null || true)"
  prev_ap="$(plutil -extract EnvironmentVariables.ROOM_ACT_PORT raw "$PREV_ROOM_PLIST" 2>/dev/null || true)"
  [ -n "$prev_p" ] && PREV_ROOM_PORT="$prev_p"
  [ -n "$prev_ap" ] && PREV_ROOM_ACT_PORT="$prev_ap"
fi
if [ -f "$AGENTS/$TURN_LABEL.plist" ]; then
  PREV_TURN_PLIST="$(mktemp)"
  cp "$AGENTS/$TURN_LABEL.plist" "$PREV_TURN_PLIST"
fi
if [ -f "$HOME_DIR/turnserver.conf" ]; then
  PREV_TURN_CONF="$(mktemp)"
  cp "$HOME_DIR/turnserver.conf" "$PREV_TURN_CONF"
fi

ROLLBACK_ARMED=0
DEPLOY_START="$(mktemp)" # anything newer than this file was made by this deploy
cleanup_tmp() {
  rm -f "$DEPLOY_START" || true
  [ -n "$PREV_ROOM_PLIST" ] && rm -f "$PREV_ROOM_PLIST" || true
  [ -n "$PREV_TURN_PLIST" ] && rm -f "$PREV_TURN_PLIST" || true
  [ -n "$PREV_TURN_CONF" ] && rm -f "$PREV_TURN_CONF" || true
}

check_build() {
  local base="$1"
  local want="$2"
  local headers
  headers="$(curl -fsSI -m 2 "$base/healthz" 2>/dev/null)" || return 1
  grep -qi "^x-room-build: $want$" <<< "$(tr -d '\r' <<< "$headers")"
}

reload() {
  launchctl bootout "gui/$UID_NUM/$1" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    launchctl print "gui/$UID_NUM/$1" >/dev/null 2>&1 || break
    sleep 0.3
  done
  launchctl bootstrap "gui/$UID_NUM" "$AGENTS/$1.plist"
}

# Wait for a release to answer at both its addresses: came_up <room port> <activity port> <build>
came_up() {
  for _ in $(seq 1 40); do
    if check_build "http://127.0.0.1:$1" "$3" && check_build "http://127.0.0.1:$2" "$3"; then
      return 0
    fi
    sleep 0.25
  done
  return 1
}

# A release that changes the shape of the saved room first keeps a copy of it (backups/before-schema-N.db). The release
# before it cannot read the new shape, so going back to it means putting that copy back.
# Only such a release needs it. That a copy is newer than this deploy is not enough: whatever they erase for good is taken
# out of the old copies too, which makes those look new, and putting one of them back would lose everything since.
# old_room_copy <data folder> <file> <release>: the copy made since that file was, in a shape that release can read, if there is one
old_room_copy() {
  local reads f n
  reads="$(sed -n 's/^export const SCHEMA = \([0-9][0-9]*\).*/\1/p' "$3/src/shared/doc.ts" 2>/dev/null | head -1)" || true
  find "$1/backups" -name 'before-schema-*.db' -newer "$2" 2>/dev/null | sort | while read -r f; do
    n="${f##*before-schema-}"
    [ -n "$reads" ] && [ "${n%.db}" -le "$reads" ] || echo "$f"
  done | tail -1
}
# A room from before there was furniture keeps a copy too (backups/before-furniture.db). A release from before that can open
# the furnished room, but shows every piece as a white card: so that copy goes back in any case.
# unfurnished_copy <data folder> <file> <release>: nothing, for a release that knows what furniture is
unfurnished_copy() {
  [ -f "$3/src/shared/pieces.ts" ] || find "$1/backups" -name 'before-furniture.db' -newer "$2" 2>/dev/null
}
# put_room_back <data folder> <copy>: nothing is thrown away, the newer room is kept beside it
put_room_back() {
  local aside
  aside="$1/room-from-failed-release-$(date +%Y%m%dT%H%M%S)"
  mkdir -p "$aside"
  for f in room.db room.db-wal room.db-shm; do
    [ ! -e "$1/$f" ] || mv "$1/$f" "$aside/"
  done
  cp "$2" "$1/room.db"
  echo "put the room back as it was before this release; what the release made of it is in $aside" >&2
}

rollback() {
  [ "$ROLLBACK_ARMED" -eq 1 ] || return 0
  ROLLBACK_ARMED=0
  echo "error: the new release (build $BUILD_ID) did not come up.${PREV_REL:+ Putting the one before it back ...}" >&2
  # Restore relay config and plist first if they existed before this deploy
  if [ -n "$PREV_TURN_CONF" ] && [ -s "$PREV_TURN_CONF" ]; then
    cp "$PREV_TURN_CONF" "$HOME_DIR/turnserver.conf"
    chmod 600 "$HOME_DIR/turnserver.conf"
  fi
  if [ -n "$PREV_TURN_PLIST" ] && [ -s "$PREV_TURN_PLIST" ]; then
    cp "$PREV_TURN_PLIST" "$AGENTS/$TURN_LABEL.plist"
    chmod 600 "$AGENTS/$TURN_LABEL.plist"
    reload "$TURN_LABEL" || true
  fi
  # Restore previous release symlink and room plist
  if [ -n "$PREV_REL" ] && [ -d "$PREV_REL" ]; then
    local plain
    plain="$(unfurnished_copy "$DATA" "$DEPLOY_START" "$PREV_REL" || true)"
    if [ -n "$plain" ]; then
      launchctl bootout "gui/$UID_NUM/$ROOM_LABEL" 2>/dev/null || true
      put_room_back "$DATA" "$plain"
    fi
    ln -sfn "$PREV_REL" "$HOME_DIR/current"
    if [ -n "$PREV_ROOM_PLIST" ] && [ -s "$PREV_ROOM_PLIST" ]; then
      cp "$PREV_ROOM_PLIST" "$AGENTS/$ROOM_LABEL.plist"
      chmod 600 "$AGENTS/$ROOM_LABEL.plist"
    fi
    reload "$ROOM_LABEL" || true
    local prev_id=""
    [ -f "$PREV_REL/dist/build.txt" ] && prev_id="$(tr -d '[:space:]' < "$PREV_REL/dist/build.txt")"
    if [ -n "$prev_id" ]; then
      local back=0
      came_up "$PREV_ROOM_PORT" "$PREV_ROOM_ACT_PORT" "$prev_id" && back=1
      local copy
      copy="$(old_room_copy "$DATA" "$DEPLOY_START" "$PREV_REL" || true)"
      if [ "$back" -ne 1 ] && [ -n "$copy" ]; then
        launchctl bootout "gui/$UID_NUM/$ROOM_LABEL" 2>/dev/null || true
        put_room_back "$DATA" "$copy"
        reload "$ROOM_LABEL" || true
        came_up "$PREV_ROOM_PORT" "$PREV_ROOM_ACT_PORT" "$prev_id" && back=1
      fi
      if [ "$back" -eq 1 ]; then
        echo "the room is up again, as it was (build $prev_id)" >&2
      else
        echo "error: that one does not come up either. What it said last is in $LOGS/room.log" >&2
      fi
    fi
  fi
  # Nothing to go back to, when it is the first there ever was. It would be started again every ten seconds, for good.
  if [ -z "$PREV_REL" ]; then
    for one in "$ROOM_LABEL" "$TURN_LABEL"; do
      launchctl bootout "gui/$UID_NUM/$one" 2>/dev/null || true
      rm -f "$AGENTS/$one.plist"
    done
    rm -f "$HOME_DIR/current"
    echo "it was the first one, so nothing is running now. The settings are kept: $CONF" >&2
  fi
}

# EXIT trap guarantees rollback runs on macOS Bash 3.2 even if a failure occurs inside reload() or a conditional list
on_exit() {
  local rc=$?
  if [ "$rc" -ne 0 ] && [ "$ROLLBACK_ARMED" -eq 1 ]; then
    rollback
  fi
  cleanup_tmp
  exit "$rc"
}
trap on_exit EXIT
# (a window that is closed in the middle, or somebody's time limit, is such an end too, and has nobody left to read what is said)
trap 'exec >/dev/null 2>&1; exit 129' HUP
trap 'exit 143' TERM

# Arm rollback BEFORE mutating relay config/plist, current symlink, or room plist
ROLLBACK_ARMED=1

# ---- the call relay (so a call works whatever network each person is on) --------------------
if [ -n "$TURNSERVER" ]; then
  cat > "$HOME_DIR/turnserver.conf" <<EOF
listening-port=$TURN_PORT
listening-ip=$TS_IP
relay-ip=$TS_IP
# each device takes about nine of these per network it is on, every time the page opens, and gives them back only minutes later
min-port=49160
max-port=50159
use-auth-secret
static-auth-secret=$TURN_SECRET
realm=room
fingerprint
no-tls
no-dtls
no-cli
no-multicast-peers
# only ever pass a call from one side of the relay to the other, never to anything else on this Mac or its networks
denied-peer-ip=0.0.0.0-255.255.255.255
allowed-peer-ip=$TS_IP
no-tcp-relay
simple-log
log-file=stdout
pidfile=$HOME_DIR/turnserver.pid
EOF
  chmod 600 "$HOME_DIR/turnserver.conf"
  cat > "$AGENTS/$TURN_LABEL.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$TURN_LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$TURNSERVER</string><string>-c</string><string>$HOME_DIR/turnserver.conf</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOGS/relay.log</string>
  <key>StandardErrorPath</key><string>$LOGS/relay.log</string>
</dict></plist>
EOF
  TURN_URLS="turn:${TURN_HOST:-$TS_IP}:$TURN_PORT?transport=udp,turn:${TURN_HOST:-$TS_IP}:$TURN_PORT?transport=tcp"
else
  echo "note: coturn is not installed (brew install coturn); calls will only work when the two devices can reach each other directly"
  TURN_URLS=""
fi

# ---- promote current symlink and point LaunchAgent at stable $HOME_DIR/current path --------
ln -sfn "$REL" "$HOME_DIR/current"

# ---- the room itself ----------------------------------------------------------------------
cat > "$AGENTS/$ROOM_LABEL.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$ROOM_LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$BUN</string><string>$HOME_DIR/current/src/server/main.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$HOME_DIR/current</string>
  <key>EnvironmentVariables</key><dict>
    <key>HOME</key><string>$HOME</string>
    <key>ROOM_DATA</key><string>$DATA</string>
    <key>ROOM_DIST</key><string>$HOME_DIR/current/dist</string>
    <key>ROOM_PORT</key><string>$ROOM_PORT</string>
    <key>ROOM_ACT_PORT</key><string>$ROOM_ACT_PORT</string>
    <key>ROOM_URL</key><string>$ROOM_URL</string>
    <key>ROOM_ACT_URL</key><string>$ROOM_ACT_URL</string>
    <key>ROOM_TURN_SECRET</key><string>$TURN_SECRET</string>
    <key>ROOM_TURN_URLS</key><string>$TURN_URLS</string>
    <key>ROOM_STUN_URLS</key><string>${STUN_URLS:-}</string>
    <key>ROOM_RELAY_ONLY</key><string>$RELAY_ONLY</string>
    <key>ROOM_MUSIC</key><string>$MUSIC_APP</string>
    <key>ROOM_MUSIC_OF</key><string>${MUSIC_OF:-a}</string>
    <key>ROOM_MUSIC_COUNTRY</key><string>${MUSIC_COUNTRY:-}</string>$MORE_ENV
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOGS/room.log</string>
  <key>StandardErrorPath</key><string>$LOGS/room.log</string>
</dict></plist>
EOF
chmod 600 "$AGENTS/$ROOM_LABEL.plist"

if [ -n "$TURNSERVER" ]; then
  if ! reload "$TURN_LABEL"; then
    echo "error: failed to bootstrap $TURN_LABEL" >&2
    exit 1
  fi
fi
if ! reload "$ROOM_LABEL"; then
  echo "error: failed to bootstrap $ROOM_LABEL" >&2
  exit 1
fi

# ---- verify relay (if relay-only) and both local origins match the exact deployed build ----
if [ "$RELAY_ONLY" -eq 1 ]; then
  relay_ok=0
  for _ in $(seq 1 20); do
    if [ "$(service_state "$TURN_LABEL")" = "running" ]; then
      relay_ok=1
      break
    fi
    sleep 0.25
  done
  if [ "$relay_ok" -ne 1 ]; then
    echo "error: relay-only mode requires $TURN_LABEL to be running (got: $(service_state "$TURN_LABEL"))." >&2
    rollback
    exit 1
  fi
fi

if ! came_up "$ROOM_PORT" "$ROOM_ACT_PORT" "$BUILD_ID"; then
  echo "error: the room does not answer on this Mac. The last it wrote into $LOGS/room.log:" >&2
  tail -n 14 "$LOGS/room.log" | sed 's/k=[^ ]*/k=.../; s/^/  | /' >&2
  exit 1
fi

ROLLBACK_ARMED=0

# ---- reachable over Tailscale (only adds its own two ports; never resets anything) ---------
# Only now that the room is up: until then something else could answer at its port.
if ! serving "$HTTPS_PORT" "$ROOM_PORT" || ! serving "$HTTPS_ACT_PORT" "$ROOM_ACT_PORT"; then
  # (if Tailscale cannot do it now the room is up all the same, and what is said of it at the end says what is in the way)
  if serve "$HTTPS_PORT" "$ROOM_PORT" "$PREV_ROOM_PORT" && serve "$HTTPS_ACT_PORT" "$ROOM_ACT_PORT" "$PREV_ROOM_ACT_PORT"; then
    echo "waiting for the certificate of $TS_NAME (the first time, up to a minute) ..."
    for _ in 1 2 3 4; do ! health "$ROOM_URL" 20 >/dev/null || break; sleep 2; done
  fi
fi

# Only prune old releases AFTER the new release is verified healthy; never prune current or previous known-good release
ls -1d "$HOME_DIR"/releases/* | sort -r | tail -n +6 | while read -r old; do
  if [ "$old" = "$REL" ] || [ -n "$PREV_REL" -a "$old" = "$PREV_REL" ]; then
    continue
  fi
  rm -rf "$old"
done

echo "deployed release $STAMP (build $BUILD_ID)"
# The record player's program is made here as well, when it has changed. It is not opened, so nothing is played and macOS is
# asked for nothing; the leave it was given once holds for the new one, which is signed the same way. If it cannot be made,
# or would have to be asked about again, the one that is there stays, and the room is up in any case.
(RECORDS_APP="$HOME_DIR/Room Records.app" RECORDS_KEEP=1 bash "$ROOT/scripts/records.sh" build) || echo "note: the record player's program could not be built; everything else is up" >&2
RECORDS_APP="$HOME_DIR/Room Records.app" bash "$ROOT/scripts/records.sh" status || true
well=0
status || well=$?
# The first time, what to do next is the last thing that is said
first="$(ROOM_DATA="$DATA" ROOM_URL="$ROOM_URL" "$BUN" "$HOME_DIR/current/src/server/main.ts" links | sed -n 's/^Not set up yet\. Open: //p')" || true
if [ -n "$first" ]; then
  echo
  echo "Nobody lives here yet. Open this on a device that is signed in to your Tailscale, and type your two names. Each of you then"
  echo "gets a key of your own:"
  echo "  $first"
  echo "The other person's opens nothing until you have let them in: docs/tailscale.md says how."
fi
exit "$well"
