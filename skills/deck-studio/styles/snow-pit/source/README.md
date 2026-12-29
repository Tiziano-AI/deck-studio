# How the pictures were made

No photograph, no image model, nothing downloaded but the font. Run from this folder; each command overwrites its picture.

| Picture | What it is | Command |
|---|---|---|
| `face.jpg` | cut snow with the light behind it, repeating | `uv run --with numpy --with scipy --with pillow python faces.py` |
| `shade.jpg` | a sawn face in open shade, repeating | the same with `shade.py` |
| `field.jpg` | the surface in low sun, repeating | the same with `field.py` |
| `hoar.jpg` | the crystals of the weak layer | `./blend.sh hoar.py /tmp/hoar.png 96`, then `magick /tmp/hoar.png -quality 78 ../images/hoar.jpg` |
| `chough.png` | the bird, transparent | `./blend.sh chough.py /tmp/chough.png 64 2`, then `magick /tmp/chough.png -strip -define png:compression-level=9 ../images/chough.png` |
| `evening.jpg` | the shovel at sunset | `./blend.sh shovel.py /tmp/evening.png 64 1`, then `magick /tmp/evening.png -strip -interlace Plane -sampling-factor 4:2:0 -quality 80 ../images/evening.jpg` |
| `fonts/*.ttf` | four cuts of Commissioner | `uv run --with fonttools python fonts.py <the variable font>` |

Delete the files in `/tmp` afterwards. `blend.sh` needs Blender 5.2 in Applications; `common.py` holds its helpers. The first three need no 3D program and take seconds.
Everything with a quantity in it is drawn by `../snow.js` from the numbers in the page.

The snow science and where it comes from: [sources.md](sources.md).
