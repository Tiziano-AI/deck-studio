# How Breath was made

- `make_cuts.py` turns the variable Roboto Flex into the five files in `fonts/`: a fixed width and weight each, letterspacing and line metrics built in. You need it only to change a voice: `python3 make_cuts.py RobotoFlex.ttf ../fonts`, with fontTools and the variable font from Google Fonts (not kept here, 1.8 MB).
- `more-slides.html` holds what the deck doesn't show, ready to copy: the hospital paragraph from `style.md` on two slides, a chart of eight amounts, one huge number, a question with time to think.
- `weak.sh in.png out.png` shows a slide as a poor projector in a lit room would: a quarter of the size, slightly soft, contrast about 7:1. Needs ImageMagick.

There are no pictures, so nothing else was drawn. The fonts are modified versions of Roboto Flex under the SIL Open Font License 1.1 (`fonts/OFL.txt`), which asks that they stay under it.
