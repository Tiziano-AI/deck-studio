# How the pictures were made

Everything in `../images` comes from these scripts: no photographs, no image model, nothing downloaded. Run them from this folder; each overwrites its picture and takes a few seconds.

| Picture | Command | Change it to |
|---|---|---|
| `wrinkles.webp` | `python3 wrinkles.py` | more or fewer creases |
| `shade.webp` | `python3 shade.py` | another tree |
| `wall.jpg` | `python3 wall.py` | another plaster colour; where old bills hung |
| `torn.jpg` | `python3 torn.py` | other layers: `LAYERS` at the top. It prints, for each strip, where words fit |
| `ladder.webp` | see the top of `ladder.py` | other rolls on the rung; needs Blender 5 |

The first four need only Python with numpy, scipy and Pillow (`uv run --with numpy --with scipy --with pillow python3 torn.py`).
They describe the surface as a height map and `light.py` lights it: low sun from the upper left, blue sky, cast shadows. `ladder.py` uses the same sun.

`fonts.py` cuts the five fonts from the variable originals of Bodoni Moda and Archivo.

No picture holds a word or a quantity. Strip lengths, border widths, the road and the table are in `deck.html`, with their scale in a comment beside them.
