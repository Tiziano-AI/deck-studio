# How the deck is made

Everything is flat: HTML text and SVG paths. The only picture files are the official wordmark. Standard library Python.

- `build.py` holds this deck's words and writes `../deck.html`: `python3 -B build.py`.
- `kit.py` draws. People: `person`, `rank`, `crowd`, `stand_here` (footprints). Pages: `page`, `inside`, `held`, `picture`, `way` (time). Figures: `chart`. Anything else you can outline: `cutout`. Words: `head`, `Deck`, with `notes=` for the speaker. Each says what it wants.
- `style.css` holds colors, sizes and the two modes.
- `more.py` makes slides the deck doesn't have (long titles, four more charts, a screenshot, a share, a new object, the cast by name); `more.jpg` shows them. `rooms.jpg` is its invented screenshot.
- `cast.json` holds 20 figures: shadow and outline from above, in centimetres, feet at 0,0.
- `people.py OUT.json name ...` computes a new pose in depth; `sun.py` is its geometry: 12 degrees, shadows one and a half times as long as the thing is tall. Needs numpy (Blender's own Python has it) and is never needed for a deck.
