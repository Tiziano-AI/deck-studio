# Cutting *Sea Legs*

The band and its record maker have to approve a running order and a credit. All acts, titles, people, timings and the booking limit are fictional. Each side has 18 minutes; shifting the four-minute encore takes 22:00 / 14:00 to 18:00 / 18:00.

## Edit and rebuild

Work in a copy of the deck folder. Run these commands from its root, **not** from `source/`. The finished [deck](../deck.html) already works offline with its local fonts, images and Deck Studio runtime. No drawing runs in the browser.

- [build.py](build.py) owns the story, times in seconds, layouts, inline diagrams and tables. [jacket.css](jacket.css) owns the type, colour and stock. `python3 -B source/build.py` overwrites `deck.html` using only the Python standard library.
- The example moves the last of five matinee tracks to the end of three evening tracks. `check_story()` protects the claim that the encore fits exactly. When changing the premise, update the claim, check and groupings together. Refit the spine scale, leaders, cut pitch and label clearance to the new range. Never edit the JPEG to change a time.
- [ferry.svg](ferry.svg), [imprint.svg](imprint.svg), [head.svg](head.svg) and [shore.svg](shore.svg) are original drawings for the cover, printer's mark, cutting head and gatefold. The builder embeds them. Change their descriptions with their subjects.
- To remake the blank surfaces only, run `node source/materials.mjs`, then `python3 -B source/paper.py`. These seeded generators use Python 3 with Pillow for encoding. The first draws light grazing the grooves, with no track gaps in it; the second wraps the paper flecks across tile edges.
- The three TTFs are unmodified. Keep each SIL Open Font License in [fonts/](../fonts/) with its face: Shrikhand, Space Grotesk and Caveat.
