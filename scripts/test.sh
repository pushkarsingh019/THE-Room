#!/bin/bash
# The tests, several files at a time, so that they take as long as the slowest and not as long as all of them.
#   bash scripts/test.sh              types and the unit tests (a minute or two)
#   bash scripts/test.sh e2e          the browser tests: builds first, then runs the suites three at a time
#   bash scripts/test.sh e2e call map only these suites
#   AGAIN=1 bash scripts/test.sh      on a small computer: what fails is tried once more at the end, by itself
# What each file printed is kept, and shown for the ones that failed.
set -uo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

run() { # run <name> <command...>
  local name="$1" t=$SECONDS
  shift
  if "$@" >"$OUT/$name.log" 2>&1; then echo "ok    $name ($((SECONDS - t)) s)"; elif [ -n "${AGAIN:-}" ]; then
    echo "again $name ($((SECONDS - t)) s)$(grep -oE '\(fail\).*|not ok.*' "$OUT/$name.log" | sort -u | head -3 | sed 's/^/; /' | tr -d '\n')"
    printf '%q ' "$name" "$@" >"$OUT/$name.again"
  else
    echo "FAIL  $name ($((SECONDS - t)) s)"
    touch "$OUT/$name.failed"
  fi
}
# Browser suites watch the clock, and too many at once make each other fail. However many checkouts of this project are
# being tested on this Mac, at most six suites run at a time: each takes one of six slots, or waits for one.
SLOTS="$HOME/.cache/room-tests"
in_a_slot() {
  local i rc
  mkdir -p "$SLOTS"
  while :; do
    for i in 1 2 3 4 5 6; do
      if [ -x /usr/bin/lockf ]; then /usr/bin/lockf -s -t 0 -k "$SLOTS/$i" "$@"; else flock -n -E 75 "$SLOTS/$i" "$@"; fi # (a Mac's, and everybody else's)
      rc=$?
      [ "$rc" -eq 75 ] || return "$rc" # 75: somebody else has this one
    done
    sleep 0.5
  done
}
spare() { while [ "$(jobs -rp | wc -l)" -ge "$1" ]; do sleep 0.1; done; }

if [ "${1:-}" = "e2e" ]; then
  shift
  bun scripts/build.ts >"$OUT/build.log" 2>&1 || { cat "$OUT/build.log"; exit 1; }
  for s in ${@:-$(cd tests/e2e && ls *.test.mjs | sed 's/\.test\.mjs$//')}; do
    spare "${AT_ONCE:-3}"
    run "$s" in_a_slot node --test --test-force-exit "tests/e2e/$s.test.mjs" &
  done
else
  # Those of the record player hold a room each and listen to the clock: no more of them than this computer keeps up with.
  CORES="$(nproc 2>/dev/null || sysctl -n hw.ncpu)" # (a Mac has no nproc)
  run types bun x tsc --noEmit &
  for f in tests/unit/*.test.ts; do
    spare "${AT_ONCE:-$((CORES < 8 ? CORES : 8))}"
    # (a few of them try a great many cases, and must not fail because this Mac is busy with something else)
    run "$(basename "$f" .test.ts)" bun test --timeout 60000 --max-concurrency "$((CORES < 20 ? CORES : 20))" "$f" &
  done
fi
wait
# Many tests watch the clock, and a small computer that runs several at once is late for one or another of them: there, only
# what fails by itself as well has failed.
AGAIN=""
for f in "$OUT"/*.again; do
  [ ! -e "$f" ] || eval "run $(cat "$f")"
done
bad=0
for f in "$OUT"/*.failed; do
  [ -e "$f" ] || continue
  bad=1
  echo; echo "=== $(basename "$f" .failed)"
  # what went wrong, not everything that went right (the whole log, when it stopped before any test was run)
  grep -E -A16 '^ *not ok|\(fail\)|error( TS[0-9]+)?:' "${f%.failed}.log" | head -90 | grep . || tail -60 "${f%.failed}.log"
done
exit $bad
