#!/bin/bash
# render.sh WORKDIR [skin navy red white close bow along]   One render at a time, about two minutes for all on a fast Mac.
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; H=$(cd "$(dirname "$0")" && pwd); T=$1; shift; mkdir -p "$T"
export BLENDER_USER_RESOURCES="$T/user"
r(){ local s=$1; shift; "$B" -b --factory-startup --python-exit-code 1 -P "$H/blend/$s.py" -- "$@" >"$T/log.txt" 2>&1 || { tail -5 "$T/log.txt"; exit 1; }; echo "$1"; }
for n in ${@:-skin navy red white close bow along}; do case $n in
 skin)  r skin  "$T/skin.png" 48 1;;
 navy|red|white) r plate "$T/p-$n.png" 64 1.5 $n;;
 close) r plate "$T/p-close.png" 72 1 white close;;
 bow)   r ship  "$T/s-bow-navy.png" 96 1 bow navy; r ship "$T/s-bow-red.png" 96 1 bow red;;
 along) r ship  "$T/s-along.png" 128 1 along;;
esac; done
