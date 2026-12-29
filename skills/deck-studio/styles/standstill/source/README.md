# How the pictures were made

The page draws every run itself, from the photograph and a number; nothing here is needed to change the deck.

- `photos.py` gets phone photographs ready: upright, smaller, without location or date. It prints the `<img>` line to paste. Python with Pillow.
- `cuts.html?../images/a.jpg&../images/b.jpg` shows what ten cuts of each photograph look like, down and across. Open it in a browser and copy a number into `data-cut`.
- `prompts.md` has the wording for the twelve sample photographs, which are generated. With your own photographs you don't need it.

Sample photographs were reduced with `photos.py images 760 …` (the windows with 1300). The fonts are the Medium (500) and Black (900) cuts of Sofia Sans Condensed, taken from the variable font with fontTools' instancer. Licence: `../fonts/SofiaSansCondensed-OFL.txt`.
