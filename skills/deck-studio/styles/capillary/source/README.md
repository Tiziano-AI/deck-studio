# How to make the ink

The Orra case, people, samples and readings are fictional. The pictures are illustrations, not photographs of experiments. [ink.mjs](ink.mjs) paints the spots and the radial washes; they and all object drawings were made for this set.

To repaint the same assets, run `node source/ink.mjs` from the style folder with Node.js and ImageMagick 7 (`magick`, WebP and JPEG support) on the path. It writes the named files in [images](../images/) one at a time. No dependencies to download. The seed fixes the fibres and the disturbed fronts; encoder versions can change the bytes.

- `cotton.jpg` tiles at 512 px. The other files are individual WebP pigment layers with transparent margins. Each radial wash has a different canvas size: place by **centre**, not corner. Nothing needs to be regenerated to move a mark.
- To make a new colour, give `dyes` three positive absorption coefficients (red, green, blue). A high value removes that channel. To change only the data, leave this script alone.
- The glass, sleeve, pen, rules and leaders are original inline SVG in [deck.html](../deck.html). Keep the drawing with its local definitions. All wording, readings and table cells live in HTML. The three type families are supplied unmodified with their individual licences in [fonts](../fonts/).
