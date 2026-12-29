# How this was made
Everything is drawn by one script in the page: SVG shapes, no canvas, no network, no 3D program.

- `domino.js` is the script, readable. `deck.html` holds a copy between two marks; after a change run `python3 source/inline.py` (or `inline.py other.html`).
- `check.py` recomputes every number of this deck from the links on slide 3: `python3 source/check.py`. It is written for this story; for yours, `data-check` in the page does the counting.
- `pieces.mjs` writes the loose pieces in `images/`: `node source/pieces.mjs PATH/TO/deck-studio/scripts/browser_runtime.mjs`. For other colours add them in quotes at the end: `"--down:#ff4f1f;--lane:#62b8ab;--shade:#0b3f4a;--shadow:#0b3f4a"`.

Camera: x runs right, depth goes up and a little right, height goes up, so names stay straight and every piece shows a side. A fallen piece leans on the next one at the angle at which the two really touch. Boxes whose outlines overlap are sorted by a plane that parts them; where two pieces touch in a tight bend, the earlier one rests on the later. So runs can curve and pass behind blocks.

Font: Gabarito by Naipe Foundry, SIL Open Font License, text in `fonts/Gabarito-OFL.txt`, static cuts from its public repository.
