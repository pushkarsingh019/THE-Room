# What both deploy scripts ask of Tailscale. (It is read in by them, not run.)

# The app from the App Store brings no command: its own program is the command, when it is told so.
TS_APP="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
if ! command -v tailscale >/dev/null && [ -x "$TS_APP" ]; then
  tailscale() { TAILSCALE_BE_CLI=1 "$TS_APP" "$@"; }
fi

# What it says of this computer now: NOW_STATE is Running when it is connected, NOW_NAME is its name there, and NOW_HTTPS is
# off for as long as nobody has switched HTTPS on in that network.
tailscale_now() {
  local now
  value() { sed -n "s/^ *\"$1\": \"\(.*\)\",*\$/\1/p" <<< "$now" | head -1; }
  now="$(tailscale status --json --peers=false 2>/dev/null)" || true
  NOW_STATE="$(value BackendState)"
  NOW_NAME="$(value DNSName)"
  NOW_NAME="${NOW_NAME%.}"
  NOW_EXPIRY="$(value KeyExpiry)"
  NOW_HTTPS=on
  ! grep -q '"CertDomains": null' <<< "$now" || NOW_HTTPS=off
}

# What is in the way of a room that is there already, as far as Tailscale can tell on this computer; nothing, if it sees no fault.
# tailscale_fault <the name the room goes by> <how to give it another>
tailscale_fault() {
  # (what is not said again here, it forgets: without its name the computer would come back under another one)
  local connect="sudo tailscale up --hostname=${1%%.*} --operator=\$USER   (and open the link that it prints)"
  [ "$(uname)" != Darwin ] || connect="Open its app, and sign in or switch it on."
  tailscale_now
  if [ "$NOW_STATE" != Running ]; then
    echo "Tailscale is not connected on this computer (it says: ${NOW_STATE:-nothing}). $connect"
  elif [ "$NOW_HTTPS" = off ]; then
    echo "HTTPS is not switched on in your Tailscale network: https://console.tailscale.com/admin/dns"
  elif [ "$NOW_NAME" != "$1" ]; then
    echo "In Tailscale this computer is called $NOW_NAME now, and the room still goes by $1. $2 Your keys stay the same, but the links begin with the new name then: bash scripts/deploy.sh links"
  fi
}

# Finds out this computer's name and address there (TS_NAME, TS_IP), or says what a person has to do first. It is asked before
# anything is built or written down: with HTTPS switched off, `tailscale serve` would only show a link later on, and wait.
tailscale_ready() {
  local sign_in="sudo tailscale up --hostname=room --operator=\$USER   (and open the link that it prints)"
  [ "$(uname)" != Darwin ] || sign_in="Open the Tailscale app, and sign in or switch it on."
  if ! command -v tailscale >/dev/null; then
    echo "error: Tailscale is not on this computer. It is how the two of you will reach the room, and nobody else." >&2
    if [ "$(uname)" = Darwin ]; then echo "  https://tailscale.com/download      (or brew install --cask tailscale-app)" >&2; else echo "  curl -fsSL https://tailscale.com/install.sh | sh" >&2; fi
    echo "  $sign_in" >&2
    echo "  docs/tailscale.md has the rest. Then run this again." >&2
    exit 1
  fi
  tailscale_now
  if [ "$NOW_STATE" != Running ]; then
    echo "error: Tailscale is not connected on this computer${NOW_STATE:+ (it says: $NOW_STATE)}." >&2
    echo "  $sign_in" >&2
    echo "  Then run this again." >&2
    exit 1
  fi
  if [ "$NOW_HTTPS" = off ]; then
    cat >&2 <<EOT
error: HTTPS is not switched on yet in your Tailscale network, and without it no browser gives the room a camera.
  1. The room's address will be https://$NOW_NAME, and that name becomes public for good: every certificate
     is written in a public list. For another name: https://console.tailscale.com/admin/machines, the menu of this
     computer, Edit machine name.
  2. https://console.tailscale.com/admin/dns: under HTTPS Certificates, Enable HTTPS.
  3. Run this again.
EOT
    exit 1
  fi
  TS_NAME="$NOW_NAME"
  TS_IP="$(tailscale ip -4 | head -1)"
  # (whoever had HTTPS on already has not been told this above; there is time until the room is built)
  echo "The room's address will be https://$TS_NAME, and that name becomes public for good, as with every certificate. If it says"
  echo "who you are, stop this now (Ctrl-C), and give the computer another one first: docs/tailscale.md, step 3."
}

# Does Tailscale already lead somewhere from this port of TS_NAME? serving <port> [<the port here that it has to lead to>]
# (Of an older name it may still have the entry, and that one opens nothing any more. The answer is read whole first:
# `... | grep -q` with pipefail would take a port that is in use for a free one. And 443 would be listed without its number: the
# room is never there.)
serving() {
  local now
  now="$(tailscale serve status 2>/dev/null)" || true
  now="$(grep -A1 -E "://$TS_NAME:$1([[:space:]]|\(|$)" <<< "$now")" || return 1
  [ -z "${2:-}" ] || grep -qE "://127\.0\.0\.1:$2/?$" <<< "$now"
}
# Only ever adds: what else this computer offers there stays as it is, and only what led to the room's own port of before is led to
# the new one. Tailscale's own words are shown, since it may want something. serve <port> <the room's port here> [<the one before>]
serve() {
  if serving "$1" && { [ "${3:-$2}" = "$2" ] || ! serving "$1" "$3"; }; then return; fi
  tailscale serve --bg --https="$1" "http://127.0.0.1:$2"
}

# Tailscale signs a computer out after 180 days unless it is told not to, and then the room is gone for both of them.
key_note() {
  tailscale_now
  [ -z "$NOW_EXPIRY" ] || echo "note: Tailscale signs this computer out on ${NOW_EXPIRY%%T*}, and then nobody gets in. docs/tailscale.md says how to switch that off."
}
