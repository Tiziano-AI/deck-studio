#!/bin/bash
# bl.sh script.py args...   isolated background Blender, low priority, at most 20 minutes
W="$(cd "$(dirname "$0")" && pwd)"; s=$1; shift
export BLENDER_USER_RESOURCES="${TMPDIR:-/tmp}/tulip-blender"; mkdir -p "$BLENDER_USER_RESOURCES"
nice -n 10 perl -e 'alarm 1200; exec @ARGV' "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" -b --factory-startup --python-exit-code 1 -P "$W/$s" -- "$@" 2>&1 | grep -vE '^(Fra:|Saved:|Blender|Read|$)' | tail -25
exit ${PIPESTATUS[0]}
