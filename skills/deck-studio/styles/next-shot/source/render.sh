#!/bin/bash
# render.sh <picture> <out.png> [scale] [samples] : one quiet Blender run, nothing else touched
cd "$(dirname "$0")" && export BLENDER_USER_RESOURCES="${TMPDIR:-/tmp}/next-shot-blender" && mkdir -p "$BLENDER_USER_RESOURCES"
nice -n 10 "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" -b --factory-startup --python-exit-code 1 -P make.py -- "$@" 2>&1 | grep -E "Error|error|Traceback|line |Saved" ; exit "${PIPESTATUS[0]}"
