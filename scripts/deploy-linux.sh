#!/bin/bash
# Puts the room on this Linux computer and keeps it running, in Docker (compose.yaml): the room itself, HTTPS in front of
# it, and the relay for calls. scripts/deploy.sh comes here by itself when it is not on a Mac.
#   bash scripts/deploy.sh room.example.org   the first time, on a server that this name leads to
#   bash scripts/deploy.sh tailscale          the first time, on a computer at home that you both reach over Tailscale
#   bash scripts/deploy.sh                    update, and start
#   bash scripts/deploy.sh status             show what is running, and where
#   bash scripts/deploy.sh links              each person's private link (whoever has one comes in as that person)
#                                             (`links new Ana` makes Ana another one; the old one then opens nothing)
#   bash scripts/deploy.sh asks               what they asked for while decorating that still has to be built
# Safe to run again: the room is kept, and so are the settings (.env, made the first time).
set -Eeuo pipefail
exec </dev/null # (nothing here asks anything, and `docker compose exec` would eat the lines that come after this one in a script)
cd "$(dirname "$0")/.."
. scripts/tailscale.sh
# Only what is in .env counts: Docker would take the same names from this shell first.
unset COMPOSE_PROFILES $(grep -oE '\$\{[A-Z_]+' compose.yaml | tr -d '${')

usage() { sed -n 's/^#   //p' scripts/deploy-linux.sh; }
fail() { # fail <what is wrong> [what to do about it...]
  echo "error: $1" >&2
  shift
  [ $# -eq 0 ] || printf '  %s\n' "$@" >&2
  exit 1
}
setting() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1; }
set_setting() {
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi
}

# ---- Docker ---------------------------------------------------------------------------------
docker_ready() {
  local bits
  bits="$(getconf LONG_BIT 2>/dev/null)" || bits=64
  case "$(uname -m) $bits" in # (a Raspberry Pi can have a 32-bit system on a 64-bit kernel)
    "x86_64 64" | "aarch64 64" | "arm64 64") ;;
    *) fail "this is a $bits-bit system ($(uname -m)), and what the room runs on is there for 64-bit ones only (x86_64 or aarch64)." ;;
  esac
  command -v docker >/dev/null || fail "Docker is not installed." \
    "https://docs.docker.com/engine/install/, or Docker's own script: curl -fsSL https://get.docker.com | sudo sh"
  local about
  if ! about="$(docker info -f '{{.OperatingSystem}} {{.SecurityOptions}}' 2>&1)"; then
    case "$about" in
      *"permission denied"*) fail "this account may not use Docker." "Run the same thing with sudo in front." ;;
      *infoReport*) fail "what is called docker here is Podman, and the room needs Docker itself." "https://docs.docker.com/engine/install/" ;;
      *) fail "Docker is not running." "sudo systemctl enable --now docker" ;;
    esac
  fi
  case "$about" in
    *"Docker Desktop"* | *rootless*) echo "note: the room was made with Docker Engine, and never tried with Docker Desktop or Docker without root, as this is." >&2 ;;
  esac
  docker compose version >/dev/null 2>&1 || fail "Docker is here, but its 'compose' part is not. It is a package of its own:" \
    "docker-compose-plugin with Docker's own Docker, docker-compose-v2 with Ubuntu's, docker-compose with Fedora's and Debian's." \
    "(Debian 12 has none that will do. There, take Docker's own Docker: https://docs.docker.com/engine/install/debian/)"
  compose ls -q >/dev/null 2>&1 || fail "Docker's 'compose' part is too old here ($(docker compose version --short))." \
    "Bring Docker and it up to date: https://docs.docker.com/engine/install/" \
    "(Was it put there by hand once? Then that file stays in use until it is taken away. docker info says where it is.)"
  [ ! -e .env ] || [ -r .env ] || fail "this account may not read the room's settings ($PWD/.env)." "Run the same thing with sudo in front, as the first time."
}
compose() { docker compose --progress quiet "$@"; }
export FILES="$(cat deploy/* | cksum | tr ' ' -)" # (Docker does not look into the files that a container is given)
# a program in the room's container: the one that is running or, when none is, one just for this
in_room() {
  if [ -n "$(compose ps -q --status running room)" ]; then compose exec -T room "$@"; else compose run --rm --no-deps -T room "$@"; fi
}
# There is one room to a computer, whichever folder this is. If it was set up from another one its settings are in there, and
# setting it up from here would start it again with new ones.
lives_elsewhere() {
  local there
  there="$(docker ps -a --filter label=com.docker.compose.project=room --filter label=com.docker.compose.service=room \
    --format '{{.Label "com.docker.compose.project.working_dir"}}' | head -1)"
  [ ! -f "$there/.env" ] || fail "there is a room on this computer already. It was set up from another folder, and its settings are there: $there" \
    "Go to that folder, and run the same thing there. (Is this here a newer copy of the code? Then bring the .env over from there, and run it here.)"
}

# ---- is it there? ---------------------------------------------------------------------------
leads_to() { getent ahostsv4 "$1" | awk 'NR == 1 { print $1 }'; }
over_tailscale() { [ -n "$(setting RELAY_ADDRESS)" ]; }
address() {
  local port
  port="$(setting HTTPS_PORT)"
  echo "https://$(setting ROOM_ADDRESS)${port:+:$port}"
}
# The link that makes the room, for as long as nobody has opened it
first_link() { in_room bun src/server/main.ts links | sed -n 's/^Not set up yet\. Open: //p'; }
# the room itself, at both its ports, as the release that is in the container
answers() {
  compose exec -T room bun -e '
    const build = (await Bun.file("dist/build.txt").text()).trim();
    for (const port of [4477, 4478]) {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (!res.ok || res.headers.get("x-room-build") !== build) process.exit(1);
    }' >/dev/null 2>&1
}
# A device asks a relay how it looks from there (STUN), and so does this. It asks from beside it: whether the outside gets as
# far as that cannot be seen from here.
relay_answers() {
  in_room bun -e '
    const { address } = await require("node:dns/promises").lookup("relay", 4);
    const ask = Buffer.alloc(20);
    ask.writeUInt16BE(1, 0);
    ask.writeUInt32BE(0x2112a442, 4);
    crypto.getRandomValues(ask.subarray(8));
    const line = await Bun.udpSocket({ socket: { data: (_, got) => process.exit(got.readUInt16BE(0) === 0x101 ? 0 : 1) } });
    for (let i = 0; i < 6; i++, await Bun.sleep(500)) line.send(ask, 3478, address);
    process.exit(1);' >/dev/null 2>&1
}
# https_answers <port> [here]: the room as a browser comes to it. `here` goes straight to this computer, whatever the name says.
https_answers() {
  local name here
  name="$(setting ROOM_ADDRESS)"
  here="$(setting RELAY_ADDRESS)"
  if [ "${2:-}" = here ]; then set -- "$1" --resolve "$name:$1:${here:-127.0.0.1}"; else set -- "$1"; fi
  curl -fsS -m 5 -o /dev/null "${@:2}" "https://$name:$1/healthz" 2>/dev/null
}

# What can be said about an address that does not answer although the room does: why_no_https <port>
why_no_https() {
  local fault=""
  ! over_tailscale || fault="$(tailscale_fault "$(setting ROOM_ADDRESS)" "Run bash scripts/deploy.sh tailscale.")"
  if [ -n "$fault" ]; then
    echo "$fault"
  elif https_answers "$1" here; then
    echo "It is there, but this computer does not get to it by its name, $(setting ROOM_ADDRESS). Another one may: try it."
  else
    echo "bash scripts/deploy.sh puts back what is missing, and says what is in the way when it cannot."
  fi
}

status() {
  local ok=0 room=1 port first closed=""
  yes_or_no() {
    local what="$1"
    shift
    if "$@"; then echo "$what yes"; else
      echo "$what NO"
      ok=1
      return 1
    fi
  }
  yes_or_no "the room answers:   " answers || { room="" && echo "  To start it: bash scripts/deploy.sh (what it said last: docker compose logs room)"; }
  for port in "$(setting HTTPS_PORT)" "$(setting HTTPS_ACT_PORT)"; do
    port="${port:-443}"
    yes_or_no "$(printf '%-20s' "HTTPS at port $port:")" https_answers "$port" || closed="$port"
  done
  [ -z "$closed" ] || [ -z "$room" ] || echo "  $(why_no_https "$closed")"
  yes_or_no "the relay answers:  " relay_answers || echo "  Some calls need it. To start it: bash scripts/deploy.sh (what it said last: docker compose logs relay)"
  ! over_tailscale || key_note
  echo "address:             $(address)"
  echo "settings:            $PWD/.env"
  echo "logs:                docker compose logs room   (or relay, or web)"
  first="$(first_link)" || true
  if [ -n "$first" ]; then echo "set it up:           $first"; else echo "private links:       bash scripts/deploy.sh links"; fi
  return $ok
}

case "${1:-}" in
  help | -h | --help)
    usage
    exit 0
    ;;
  status | links | asks)
    if [ ! -f .env ]; then
      ! command -v docker >/dev/null || { docker_ready && lives_elsewhere; }
      fail "the room is not set up here yet (there is no $PWD/.env)."
    fi
    docker_ready
    if [ "$1" = status ]; then status; else in_room bun src/server/main.ts "$@"; fi
    exit $?
    ;;
esac

# ---- where the two of you will reach it -----------------------------------------------------
[ $# -le 1 ] || { usage >&2; exit 2; }
want="$(tr '[:upper:]' '[:lower:]' <<< "${1:-}")" # (as a browser writes it)
want="${want#https://}"
want="${want%/}"
if [ -z "$want" ] && [ ! -f .env ]; then
  echo "Where will the two of you reach the room? The first time, say so:" >&2
  usage | head -2 >&2
  exit 2
fi
docker_ready
[ -f .env ] || lives_elsewhere
command -v curl >/dev/null || fail "curl is missing." "sudo apt install curl"

# Does this name lead to this server? (Many a rented server only knows its private address: then there is no telling.)
check_name() {
  local to mine public
  to="$(leads_to "$1")" || true
  # (many a server is told that its own name is itself, and then cannot say what the others see)
  case "$to" in 127.*) return ;; esac
  mine="$(ip -4 -o addr show | awk '{ sub("/.*", "", $4); print $4 }')"
  public="$(grep -vE '^(127|10|192\.168|169\.254|172\.(1[6-9]|2[0-9]|3[01])|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))\.' <<< "$mine" | head -1)" || true
  if [ -z "$to" ]; then
    fail "the name $1 leads nowhere yet." \
      "Where you got the name, give it an A record with this server's address${public:+ ($public)}." \
      "It can take some minutes until that is known. Then run this again."
  fi
  if [ -n "$public" ] && ! grep -qxF "$to" <<< "$mine"; then
    fail "the name $1 leads to $to, but this server is at $public." \
      "Change its A record to $public. If the name is at Cloudflare, switch its proxy off too (the cloud has to be grey):" \
      "a call cannot go through that. Then run this again."
  fi
}

if [ -n "$want" ]; then
  profiles=domain port="" act_port=8443 relay=""
  case "$want" in
    tailscale | *.ts.net)
      tailscale_ready
      want="$TS_NAME" profiles="" port=8445 act_port=8446 relay="$TS_IP" # (443 may well belong to something else at home)
      ! over_tailscale || port="$(setting HTTPS_PORT)" act_port="$(setting HTTPS_ACT_PORT)" # (it only has another name now)
      ;;
    *[!A-Za-z0-9.-]* | .* | *..*) fail "'$want' is not a name that a browser could go to." "It has to be like room.example.org." ;;
    *.*)
      ! grep -qE '^[0-9.]+$' <<< "$want" || fail "the room needs a name, not only an address: a browser gives no camera to a page without HTTPS." \
        "Point a name at $want, and run this again with the name. docs/setup-server.md says how to come by one."
      check_name "$want"
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
  [ -f .env ] || (umask 077 && cp .env.example .env)
  set_setting ROOM_ADDRESS "$want"
  set_setting COMPOSE_PROFILES "$profiles"
  set_setting HTTPS_PORT "$port"
  set_setting HTTPS_ACT_PORT "$act_port"
  set_setting RELAY_ADDRESS "$relay"
  # (over Tailscale the relay sees nobody's address on the internet, and cannot tell them how they look from outside)
  [ -z "$relay" ] || grep -q '^STUN_URLS=' .env || set_setting STUN_URLS stun:stun.cloudflare.com:3478
fi
[ -n "$(setting RELAY_SECRET)" ] || set_setting RELAY_SECRET "$(head -c 24 /dev/urandom | od -An -v -tx1 | tr -d ' \n')"
chmod 600 .env

# Does something else on this computer have one of the ports? (Asked only while nothing of the room runs: then it is not the room.)
relay_port="$(setting RELAY_PORT)"
relay_port="${relay_port:-3478}"
if [ -z "$(compose ps -q --status running)" ]; then
  ports="4477 4478 $relay_port"
  [ "$(setting COMPOSE_PROFILES)" != domain ] || ports="80 443 8443 $ports"
  for port in $ports; do
    case "$port" in
      "$relay_port") instead="Write another one into $PWD/.env then, such as RELAY_PORT=3578, and run this again." ;;
      4477 | 4478) instead="" ;;
      *) instead="docs/setup-server.md: When there is a web server on it already." ;;
    esac
    [ -z "$(ss -Hltnu "sport = :$port" 2>/dev/null)" ] || fail "something else on this computer has port $port, and the room needs it." \
      "This says what it is: sudo ss -ltnup 'sport = :$port'" ${instead:+"(Does it have to stay? $instead)"}
  done
fi

# ---- build it, and put it in the place of the one that is running ---------------------------
# The last release that came up is kept as room:good. (Docker may forget the old one as soon as there is a new `room`.)
good="$(docker image inspect -f '{{.Id}}' room:good 2>/dev/null)" || good=""
docker compose build --pull room
compose pull --ignore-buildable >/dev/null 2>&1 || true # (what else is new; the ones that are here will do as well)

in_data() { compose run --rm --no-deps -T --entrypoint sh room -c "cd /data && $1"; }
wait_for_it() { # it is given a minute, but not when it has fallen over three times by then
  local id
  id="$(compose ps -aq room)"
  for _ in $(seq 60); do
    if answers; then return 0; fi
    [ "$(docker inspect -f '{{.RestartCount}}' "$id")" -lt 3 ] || return 1
    sleep 1
  done
  return 1
}
# When the new release does not come up, everything is put back as it was: the release before it, and the room itself, which
# the new one may have written down in a way that the old one cannot read.
put_back() {
  trap - EXIT
  set +e # (a line that is lost takes no more words, and that must not be the end of it)
  echo "error: the room did not come up. This is the end of its log:" >&2
  compose logs --no-log-prefix --tail 20 room >&2
  [ -n "$good" ] || exit 1
  echo "putting the release before it back" >&2
  compose stop room
  if [ -n "$copied" ]; then in_data 'rm -f room.db* && mv before-update/* . && rmdir before-update'; else in_data 'rm -rf before-update'; fi
  docker tag room:good room
  compose up -d --no-build room
  if wait_for_it; then echo "the room is up again, as it was" >&2; else echo "error: that one does not come up either: docker compose logs room" >&2; fi
  exit 1
}
copied=""
trap '' HUP # (from here on it goes on to its end, also when the line to this computer is lost)
trap put_back EXIT
# (the image of a room outlives a room that was taken away: then this is a new one, and there is nothing to keep a copy of)
if [ -n "$good" ] && in_data '[ -e room.db ]'; then
  compose stop room
  in_data 'rm -rf before-update && mkdir before-update && cp -p room.db* before-update/'
  copied=1
fi
docker compose up -d --remove-orphans
[ "$(setting COMPOSE_PROFILES)" = domain ] || compose --profile domain rm -sf web >/dev/null 2>&1 || true # (from when it had a domain)
wait_for_it
trap - EXIT
[ -z "$good" ] || in_data 'rm -rf before-update' # (what they erase for good must not go on being there)
docker tag room room:good
[ -z "$good" ] || [ "$good" = "$(docker image inspect -f '{{.Id}}' room)" ] || docker image rm "$good" >/dev/null 2>&1 || true
echo "the room is up"

# ---- can it be reached? ---------------------------------------------------------------------
port="$(setting HTTPS_PORT)" act_port="$(setting HTTPS_ACT_PORT)"
port="${port:-443}"
if over_tailscale; then
  TS_NAME="$(setting ROOM_ADDRESS)"
  serve "$port" 4477
  serve "$act_port" 4478
fi
reached() { https_answers "$port" here && https_answers "$act_port" here; }
if ! reached; then
  echo "waiting for a certificate for $(setting ROOM_ADDRESS) (a minute or two the first time)"
  for _ in $(seq 45); do
    if reached; then break; fi
    sleep 2
  done
fi
if ! reached; then
  if over_tailscale; then
    fail "the room is up, but it does not answer at $(address) yet." "See what Tailscale says: tailscale serve status, and docs/tailscale.md" \
      "bash scripts/deploy.sh status tells when it is there."
  fi
  why="$(compose logs --no-log-prefix web | sed -nE 's/.*"level":"error".*"error":"(([^"\\]|\\.)*)".*/\1/p' | tail -1 | sed 's/\\"/"/g')" || true
  fail "the room is up, but it does not answer at $(address) yet: there is no certificate for that name." \
    ${why:+"What was said about it: $why"} \
    "- Are ports 80, 443 and 8443 (TCP) open to the internet, also in the firewall that your provider has?" \
    "- Does the name lead to this server, and only there? (An AAAA record that leads elsewhere is in the way too.)" \
    "It goes on trying by itself. bash scripts/deploy.sh status tells when it is there."
fi
relay_answers || echo "warning: the relay for calls does not answer, and some calls need it. See what it says: docker compose logs relay" >&2
echo
echo "The room is at $(address)"
if over_tailscale; then
  echo "Only devices that your Tailscale network lets in get there. docs/tailscale.md says how to let the other person in."
  key_note
else
  echo "These have to be open to the internet, also at your provider: TCP 80, 443, 8443 and $relay_port, and UDP $relay_port (for calls)."
fi
first="$(first_link)"
if [ -z "$first" ]; then echo "Your private links: bash scripts/deploy.sh links"; exit; fi
echo
echo "Nobody lives here yet. Open this$(over_tailscale && echo " on a device that is signed in to your Tailscale" || true), and type your two names. Each of you then"
echo "gets a key of your own:"
echo "  $first"
