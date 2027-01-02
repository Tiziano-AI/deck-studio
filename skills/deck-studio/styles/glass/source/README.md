# How this deck was made

| File | Does | Needs |
|---|---|---|
| `reed.py` | flat reeded glass as SVG paths, and the optics for slide 6 | Python 3 |
| `try_it.py` | the test without a 3D program: photographs, compression, filters | Python 3, ImageMagick |
| `glass.py` | the still life behind real, ray-traced glass | Blender 5.2 with a Metal GPU (set `compute_device_type` for another) |
| `pictures.sh DIR` | turns the renders in DIR into `../images/*.jpg` | ImageMagick |
| `other-tests.jpg` | the same still life compressed (quality 80, 20, 8, 3), then behind four coloured filters | made with `try_it.py` |

New words or numbers: change `deck.html`. No picture has a word or a number in it, so redraw what stands for one:

- Slide 2: a slat is one bathroom, 190 × 12 px with a dark lower edge of 3, every 15 px from y = 330. A window is as tall as all 36.
- Slide 6: the cup is 8.5 cm across and a reed 2 cm wide. `reed.py` prints how far one reed looks.
- Slide 7: £ for 36 panes of half a square metre; fitting is £85 a window.

The renders, one at a time, a few seconds each:

    B="blender -b --factory-startup --python-exit-code 1 -P glass.py --"
    $B row row.png 2560 1440 260
    $B macro macro.png 2560 1440 260
    $B night night.png 2560 1440 320
    $B strip strip-Reed20.png 920 244 200 "Reed 20"        # and Clear, Reed 6, Block 16, Rain, Satin
    $B steps step-Satin-40.png 1060 560 200 "Satin" 40     # and 100 and 10; the same for Reed 20

File names are glass names without spaces. The cup stands 8 cm behind the glass unless you give another distance.

**Where the optics come from.** Reed 20 has round reeds 20 mm wide and 3.4 mm high in glass of index 1.5. `python3 reed.py` follows the outermost rays by Snell's law: about 28 cm of the room at 40 cm. Satin is rough glass; `$B edge edge.png 800 40 600 Satin 40` pictures a black and white card behind it, and the step from 90% to 10% brightness was 3.5 cm wide at 40 cm and 8.8 cm at a metre. So on slide 6 the smear is 0.088 of the distance. Measure again if you change `SATIN`.

The people, the building, the prices, the daylight figures and the recognition test are invented. Proza Libre is by Jasper de Waard, SIL Open Font License, text in `../fonts/`.
