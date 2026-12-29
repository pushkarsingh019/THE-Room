#!/bin/bash
# Connects the record player in the room to the Music app on this Mac. Run it once, sitting at this Mac:
#   bash scripts/records.sh           builds the small program that talks to Music, asks macOS for leave, plays a first song
#                                     (when it is connected already it says so, and does nothing)
#   bash scripts/records.sh again     all of that once more, on purpose
#   bash scripts/records.sh status    is it there, and is it of today? (changes nothing, asks nothing)
#   bash scripts/records.sh build     only builds it, quietly: scripts/deploy.sh does that by itself
#
# What macOS will ask, once each:
#   1. perhaps: "codesign wants to sign using key ... in your keychain". Your own login password; choose Always Allow.
#      It signs the program with your Apple developer certificate, if there is one on this Mac, so that macOS knows it
#      again after an update. Without a certificate it works too, but macOS asks the two questions below again whenever
#      the program itself has changed.
#   2. "Room Records" wants access to control "Music". Allow. For reading the library and playing one song at a time.
#   3. "Room Records" would like access to record your system audio. Allow. It listens to Music and to nothing else, and
#      keeps nothing. (There is no kinder question for this on a Mac.)
#
# What it plays is then heard by the other person too, live. Apple's terms are for personal use, with an individual membership
# on one device at a time, and do not let you share the music: docs/records.md. Whether you connect it is for you to decide.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="${RECORDS_APP:-$HOME/.local/share/room/Room Records.app}"
WORK=""
TAIL=""
# (the program looks whether its paper is still there: when this is stopped in the middle, it stops as well)
tidy() {
  [ -z "$TAIL" ] || kill "$TAIL" 2>/dev/null || true
  [ -z "$WORK" ] || rm -rf "$WORK"
}
trap tidy EXIT
trap 'exit 130' INT TERM

# (the files in one order, whatever language this shell speaks)
source_hash() { (export LC_ALL=C; cd "$ROOT/music" && cat ./*.swift Info.plist | shasum -a 256 | cut -c1-16); }
built_hash() { cat "$APP/Contents/Resources/source.txt" 2>/dev/null || true; }
# The program writes this down for itself once sound has come through (music/FirstTime.swift), under its name and not
# under its place: so it is known wherever the program lies.
heard() { [ "$(defaults read com.pushkar.room-records "sound has come through" 2>/dev/null || true)" = 1 ]; }
# macOS gives its leave to a program that is signed in a certain way, wherever it lies: would it know this one again as that one?
known_as() { # known_as <the one it knows> <the new one>
  local rule
  rule="$(codesign -d -r- "$1" 2>/dev/null | sed -n 's/^\(# \)\{0,1\}designated => //p')"
  [ -n "$rule" ] && codesign --verify -R="$rule" "$2" 2>/dev/null
}

# Can this Mac have a record player at all?
able() { [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 26 ] && [ "$(uname -m)" = arm64 ]; }

status() {
  if [ ! -d "$APP" ] && ! able; then
    echo "record player: this Mac cannot have one (it takes macOS 26 or newer, and Apple's own chip). Everything else works without."
    return 1
  elif [ ! -d "$APP" ]; then
    echo "record player: not connected to Music, and it need not be. docs/records.md says what it does, and how: bash scripts/records.sh"
    return 1
  elif [ "$(built_hash)" != "$(source_hash)" ]; then
    echo "record player: its program has changed since it was built. At this Mac: bash scripts/records.sh"
    return 1
  fi
  if ! heard; then
    echo "record player: its program is there, and has not been given leave yet. At this Mac, once: bash scripts/records.sh"
    return 1
  fi
  echo "record player: connected ($APP)"
}

# (`stranger`: macOS will not know the new program again, and asks once more)
stranger=""
build() {
  # (a deploy makes it where there is one, or was. Who never asked for a record player is not asked for a password either)
  if [ -n "${RECORDS_KEEP:-}" ] && [ ! -d "$APP" ] && ! heard; then return; fi
  if ! able; then
    echo "error: this needs macOS 26 or newer, on a Mac with Apple's own chip." >&2
    exit 1
  fi
  # (xcode-select only looks; without the tools xcrun would open a window of its own)
  if ! xcode-select -p >/dev/null 2>&1 || ! xcrun --find swiftc >/dev/null 2>&1; then
    echo "error: Apple's command line tools are missing. Install them with: xcode-select --install" >&2
    exit 1
  fi
  if [ "$(built_hash)" = "$(source_hash)" ] && codesign --verify --strict "$APP" 2>/dev/null; then
    return
  fi
  echo "building the program that talks to Music ..."
  WORK="$(mktemp -d)"
  local new="$WORK/Room Records.app" who
  mkdir -p "$new/Contents/MacOS" "$new/Contents/Resources"
  (cd "$ROOT/music" && xcrun swiftc -O -target arm64-apple-macos26.0 ./*.swift -o "$new/Contents/MacOS/records")
  cp "$ROOT/music/Info.plist" "$new/Contents/Info.plist"
  source_hash > "$new/Contents/Resources/source.txt"
  # its name to macOS: with a certificate it stays the same program after every change
  who="${RECORDS_SIGN:-$(security find-identity -v -p codesigning | awk '/Apple Development|Developer ID Application/ && !id {id=$2} END {print id}')}"
  if [ -z "$who" ] || [ "$who" = "-" ]; then
    who="-"
    stranger=yes
    echo "(no developer certificate is used: macOS will ask again whenever this program changes)"
  else
    echo "(macOS may ask for the key of your developer certificate: that is this program being signed)"
  fi
  codesign --force --timestamp=none --sign "$who" "$new"
  [ "$(basename "$APP")" = "Room Records.app" ] || { echo "error: $APP is not the name of this program." >&2; exit 1; }
  if [ -d "$APP" ] && ! known_as "$APP" "$new"; then
    stranger=yes
    if heard && [ -n "${RECORDS_KEEP:-}" ]; then
      echo "record player: it goes on with the program it has. The new one is not signed as that one was, and macOS would ask"
      echo "about it again. At this Mac, when it suits you: bash scripts/records.sh"
      return
    fi
  fi
  mkdir -p "$(dirname "$APP")"
  # (one that is running lets go of Music by itself when the room hangs up; the new one is used from the next record on)
  [ ! -d "$APP" ] || mv "$APP" "$WORK/before.app"
  mv "$new" "$APP"
  echo "built: $APP"
}

first_time() {
  local paper rc=0
  [ -n "$WORK" ] || WORK="$(mktemp -d)"
  paper="$WORK/paper"
  : > "$paper"
  echo
  tail -n +1 -f "$paper" &
  TAIL=$!
  "${RECORDS_OPEN:-/usr/bin/open}" -n -W -a "$APP" --args --first-time "$paper" || rc=$?
  sleep 0.5
  kill "$TAIL" 2>/dev/null || true
  wait "$TAIL" 2>/dev/null || true
  TAIL=""
  [ "$rc" -eq 0 ] && grep -q '^ok\.$' "$paper"
}

case "${1:-}" in
  status) status ;;
  build) build ;;
  able) able ;; # (no word for a person: scripts/deploy.sh asks it)
  "")
    before="$(built_hash)"
    heard || printf '%s\n' "What the Music app of this Mac plays will be heard by the other person too, live. Apple's terms are for personal use, and" \
      "do not let you share the music (docs/records.md). Whether you connect it is for you to decide: ctrl-C stops this." ""
    build
    if heard && [ -z "$stranger" ]; then
      [ "$before" = "$(source_hash)" ] || echo "its program is of today now."
      echo "The record player is connected already: there is nothing to do, and nothing was asked or played."
      echo "(bash scripts/records.sh again goes through all of it once more.)"
    else
      first_time
    fi
    ;;
  again)
    build
    first_time
    ;;
  *)
    sed -n '2,7p' "$0"
    exit 1
    ;;
esac
