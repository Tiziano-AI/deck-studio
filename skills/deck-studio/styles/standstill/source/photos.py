#!/usr/bin/env python3
"""Get phone photographs ready: turn them upright, shrink them, and leave out where and when they were taken.
usage: photos.py OUTDIR LONGEST_SIDE photo.jpg [more.jpg ...]      (needs Pillow; it can't open HEIC, so export those as JPEG)
760 is enough for a photograph in a row or a strip, 1300 for one that fills the slide."""
import sys, pathlib
from PIL import Image, ImageOps

out, side = pathlib.Path(sys.argv[1]), int(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
for name in sys.argv[3:]:
    im = ImageOps.exif_transpose(Image.open(name)).convert("RGB")
    im.thumbnail((side, side), Image.LANCZOS)
    clean = Image.new("RGB", im.size)
    clean.paste(im)                       # a fresh picture carries no location, date or phone
    to = out / (pathlib.Path(name).stem.lower().replace(" ", "-") + ".jpg")
    if to.resolve() == pathlib.Path(name).resolve(): sys.exit(f"{to} would overwrite the original")
    clean.save(to, quality=80, optimize=True, progressive=True)
    print(f'<img src="images/{to.name}" width="{im.width}" height="{im.height}" alt="">   {to.stat().st_size // 1024} KB')
