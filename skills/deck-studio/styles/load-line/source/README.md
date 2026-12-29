# How the pictures were made

All from these scripts: no photographs, no image model, nothing downloaded. Needs Blender 5.2, and Python with numpy, scipy and Pillow (fontTools for the fonts).

    ./render.sh /tmp/load-line                 # every render, one at a time; add names to redo only some
    python3 finish.py /tmp/load-line ../images # grades, sea edge, worn paint, WebP

| Picture | Scene | To change it |
|---|---|---|
| `plate-navy`, `plate-red`, `plate-white` (2880 × 1620) | `blend/plate.py` | a new paint is one line in `PAINT`; welds are the `line(...)` calls |
| `plate-white-close` | `blend/plate.py ... white close` | camera on the last lines |
| `bow-navy`, `bow-red` | `blend/ship.py ... bow` | hull shape in `half`, `stem`, `top` |
| `riding-high` | `blend/ship.py ... along` | `sea` is today's water, `old` the height of the weed, `LINE` the paint line |
| `sea-edge` | `blend/skin.py`, colored in `finish.py` | `ramp` holds the sea's colors |
| `wear-navy`, `wear-red` | `finish.py` | the threshold in `a=` sets how worn |

`python3 fonts.py Archivo.ttf ../fonts` cuts the three static fonts from the variable Archivo (SIL Open Font License, text in `../fonts`).

No picture holds a word or an amount. Those are in `deck.html`, most of them placed by the script at its foot.
