# Drawing Heron

These are original Canvas drawings for the fictional route 44. No image model, stock assets, scene files, external requests or text drawing calls are used. The finished WebPs are already in the deck; use them directly. The chart, table, cord and type live in deck.html, not in this generator.

To repaint, run from the deck folder with Node and an already prepared Deck Studio package containing its shared browser launcher:

```sh
node source/paint.mjs /path/to/deck-studio
node source/paint.mjs /path/to/deck-studio rooms bus
```

The first command replaces all art in images/. The second replaces just the named scenes. No install step. The seed and drawing scale are in each scene's page() call. The browser's Canvas WebP encoder controls compression.

- ink.js supplies brushes; figures.js supplies the heads, coats and gestures shared by bus.js and rooms.js.
- rooms.js paints each cell separately. Its cast list uses a local 178 × 103 opening. The dark slot is index 13 (file room-14.webp). A different **count** needs only an HTML edit; change the cast for new gestures.
- night.js paints the bridge, the independent roof and the small repeating tooth. kitchen.js paints the apron. relay.js makes three transparent objects.
- tickets.js leaves a 1200 × 422 field centred at (960,630), rotated −0.11 radians. Match .stub if you move it. mirror.js is Nella's reflection.
- Fonts are the unmodified Newsreader and Barlow Condensed SemiBold TrueType faces; both SIL Open Font License notices are in fonts/.
