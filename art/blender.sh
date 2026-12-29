#!/bin/bash
# Runs Blender without its window. There are two places on this Mac and no more: one for long work (bakes, whole
# pictures), and one for a short look at something being made, so that a look need not wait for a bake. Two long renders
# at once on the same graphics chip are slower than one after the other, and leave nothing for whoever is using this Mac.
# Whoever comes second to a place waits. A look that is still going after 90 seconds is not a look, and is stopped.
#   bash art/blender.sh art/empty.py -- <assets> <work> preview
#   bash art/blender.sh --quick art/look.py -- …
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
LOCKS="${LOCKS:-$HOME/.cache/room-art}"
mkdir -p "$LOCKS"
if [ "$1" != "--quick" ]; then
  exec /usr/bin/lockf -k "$LOCKS/render.lock" nice -n 5 "$BLENDER" -b -noaudio -P "$@"
fi
shift
# The 90 seconds start once the place is ours: the alarm is set inside the lock, and outlives the exec into Blender.
/usr/bin/lockf -k "$LOCKS/look.lock" nice -n 10 \
  /usr/bin/perl -e 'alarm shift; exec @ARGV or die "$ARGV[0]: $!\n"' "${LOOK_SECONDS:-90}" "$BLENDER" -b -noaudio -P "$@"
code=$?
# lockf answers 70 when what it ran was ended by a signal: the alarm, or Blender falling over.
if [ $code -eq 70 ]; then
  echo "blender.sh: this look did not finish. Either it took longer than ${LOOK_SECONDS:-90} s (make it smaller, or run it" \
    "without --quick), or Blender crashed (it says so above)." >&2
fi
exit $code
