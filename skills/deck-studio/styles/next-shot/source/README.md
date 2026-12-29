# How the pictures and shots were made

Everything here was modelled and rendered for this style. No photographs, no image model, nothing downloaded.

**A new shot** needs only Python 3: edit `shots.json`, then

    python3 shot.py shots.json                 # check it: angles, stops, what the white can see
    python3 shot.py shots.json ../deck.html    # write the trails into the page

`run` is how far the white rolls after the pot in millimetres, or `"straight"` to stop it dead straight on the next ball.
`flashes` is about how many times the white is pictured. Move the name labels in the page by hand.

What it simplifies: the white is played with stun and no side, a cushion returns a ball at the angle it came in
and at 0.8 of its speed, and rolling friction is constant. A real shot differs by a few centimetres.

**A new picture** needs Blender 5.2 (Cycles) and, for JPEG and small PNG, ImageMagick and pngquant:

    ./render.sh table table.png 1 64           # also: cloth, chalk, white, hidden, open
    ./render.sh balls some-folder 1 64         # all eight balls with their shadows
    magick table.png -sampling-factor 4:4:4 -quality 84 -interlace Plane ../images/table.jpg
    pngquant --quality 70-95 --speed 1 some-folder/ball-*.png

The third value is the size (0.5 for a draft), the fourth the samples. `hidden` and `open` read the ball positions
from `shots.json`, so render them again when a shot changes. The names in `shots.json` are the ones they look for.

| File | What |
|---|---|
| `shot.py`, `shots.json` | the geometry, and the positions somebody can type in |
| `table.py` | table, balls, cloth, lamp |
| `make.py`, `render.sh` | the pictures |
