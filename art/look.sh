#!/bin/bash
# art/look.py without the chatter:  bash art/look.sh <out.png> "mug who=a" … [views=…] [lights=…] [px=…]
cd "$(dirname "$0")/.." && bash art/blender.sh --quick art/look.py -- "$HOME/.cache/room-art/assets3d" "$@" 2>&1 | grep -E "MADE|LOOK|blender.sh|DONE|Error|error|Traceback|File \"|^    |Warning: .*(aov|node)" | grep -v "^    ^*$"
