#!/bin/sh
# renders (16-bit PNG in $1) -> ../images as JPEG. Needs ImageMagick.
cd "$(dirname "$0")/.." && mkdir -p images
for f in "$1"/*.png; do n=$(basename "$f" .png); q=80; case $n in step-Satin*|row|macro) q=86;; night) q=88;; esac
magick "$f" -depth 8 -strip -sampling-factor 4:2:0 -interlace JPEG -quality $q "images/$n.jpg"; done
