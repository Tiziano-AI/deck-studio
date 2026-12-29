# What made this folder

None of this is needed to change the deck. `deck.html` is the source: words, sizes and classes are in the slides, and the script at the end of the page draws the foam from them.

- `cells.py` draws the only picture, `images/cells.webp`: the grain of the foam, transparent, light from the upper left. The tile repeats every 420 px; the picture is 428 px because it carries 4 px of its opposite edge all round, so that no joint shows when it is scaled. Needs numpy, scipy and Pillow.
- `fonts.py` cuts the two weights in `fonts/` from the variable Gabarito (SIL Open Font License, `fonts/Gabarito-OFL.txt`). Needs fontTools and the variable font.
- `check.py` recomputes the lesson from `deck.html` itself: every date and weekday, the sums, the equinoxes, and the size of every hole and piece that stands for a number. It needs Python 3 only. It knows this lesson; for another deck, write its own.
- `more-lessons.html` shows the same foam in other lessons: completing the square, first open and then solved; German verbs; a pie of fractions; and slide 4 redrawn for a school, a bank and a hospital. It uses `../runtime`, `../fonts` and `../images`, and its script is a copy of the one in `deck.html`.
