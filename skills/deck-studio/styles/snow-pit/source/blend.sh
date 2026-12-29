#!/bin/bash
# ./blend.sh scene.py out.png [arguments...] : one quiet background render
cd "$(dirname "$0")"; s=$1; shift
nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 -P "$s" -- "$@" 2>&1 | grep -E "Error|error|Traceback|line [0-9]|took" | tail -15
exit ${PIPESTATUS[0]}
