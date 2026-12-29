#!/bin/zsh
# weak.sh in.png out.png : quarter size, slight defocus, black lifted by room light (contrast about 7:1), then shown at 2x so it can be judged
magick $1 -colorspace RGB -resize 25% -blur 0x0.6 -evaluate multiply 0.86 -evaluate add 14% -colorspace sRGB -filter point -resize ${3:-200}% $2
