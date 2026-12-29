# How the pictures were made

You don't need any of this to make a deck: `bed.js` plants the finished pieces in `../images`. Use it only to add a new
piece to the kit. Everything is made from code, nothing is downloaded.

| Script | Makes | Needs |
|---|---|---|
| `flames.py OUT.svg [seed] [dark] [mid] [light]` | the flamed petal, in any three colours | Python |
| `grounds.py OUTDIR` | `soil`, `sand`, `canal`, `bricks` (.jpg, repeat without a seam) | numpy, Pillow |
| `sprites.py OUTDIR [name …]` | strips of flowers, leaves, cut plants, bulbs, grass, petals | Blender 5.2 |
| `people.py OUTDIR [name …]` | `cutter`, `basket`, `barge`, `band`, `villager0` to `villager5` | Blender 5.2 |
| `sideways.py OUTDIR [name …]` | `flowering`, `topped`, `bulb`, `bulb-2` | Blender 5.2 |

`plants.py` holds the flower, leaf, bulb and materials; `common.py` the camera, light and helpers. Run the Blender scripts one
at a time through `./bl.sh`, for example `./bl.sh sprites.py /tmp/out red`. It runs in the background at low priority and
stops after 20 minutes. Set `BLENDER` if the program isn't in `/Applications`.

    python3 flames.py ../images/flames.svg
    uv run --no-project --with numpy --with pillow python grounds.py ../images

## From PNG to the kit
Colours were lifted with ImageMagick before saving, `magick IN.png -modulate BRIGHTNESS,SATURATION OUT.png`:
red 106,108 · orange 104,112 · yellow 108,128 · pink 103,115 · crimson 108,112 (saved as `magenta`) · night 135,115 ·
white `-channel RGB -modulate 113,90 +channel`.

Then `cwebp -q 84 -alpha_q 90 IN.png -o ../images/NAME.webp`. Large pictures take less: cutter and basket 82, barge 74,
band 72, villagers 76, the last three with `-alpha_q 60`. The six villagers are joined first: `magick villager[0-5].png +append villagers.png`.

## Adding a piece
- Straight down, sun from the upper left as in `common.py`, transparent ground, shadow in the picture for people and boats,
  no shadow for anything `bed.js` plants (it paints one shadow for the whole bed).
- A strip is one row of square cells, one plant per cell. Give the new name its cell size in units and the width of the
  thing itself in `SPAN` and `WIDE` at the top of `bed.js`; flowers with the usual cell need no entry.
- Keep each file under 100 KB and the whole kit (`deck.html`, `style.md`, `fonts`, `images`) under 1.5 MB.
