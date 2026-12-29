# The editable PowerPoint

The PowerPoint is converted from the finished `deck.html`. It looks like the
browser's slides and opens as slides somebody could have made by hand: text in
text boxes, tables as tables, drawings as objects that move together. Convert
after the HTML has passed its [review](check-and-export.md#look), because every
later change to the HTML means converting again.

## Convert

```bash
node "$S/export_pptx.mjs" deck.html deck.pptx --report proof/pptx-export.json
```

The command compares the words in the finished file with those on the page. If one
is missing, doubled or joined to its neighbor, it names the slide and writes no
PowerPoint. It replaces a file it made itself, but not one that somebody has
changed since: give the new one another name.

Then read the report. Under each slide, `notes` lists what PowerPoint can't do like
the browser, for which element, and what became of it. It stayed as a picture, was
simplified or was left out. If the audience would miss it, change the HTML and
convert again. Expect that for text along a curve, masks, blended colors and
filters, several shadows on one thing, a gradient inside letters, vertical writing
and moving parts, of which only the last state remains.

A number after an element, such as `(input 3)`, counts that kind of element on
the slide in HTML order. Check prices, signs and punctuation where reading
directions meet, and the space between labels where another font stands in.
Double rules on a table are separate lines. If you move or resize the table in
PowerPoint, move the lines with it.

The command also draws the finished file again in the browser and compares it with
the page. Whatever an audience would see differently, for whatever reason, becomes a
note as well, with the element and its place in the slide's 1920 × 1080 pixels:
“Much lighter in the PowerPoint”, `<div.card> "Uptime" at 200,300 (700×300)`. If a
note already names that loss for the element, the finding stands there under `seen`.
Look at each place. Hidden or unreadable words always need a repair.

It draws by PowerPoint's rules, but it isn't PowerPoint. It can't see an arrow that
PowerPoint turns into an emoji, a typeface it replaces or a line it breaks
elsewhere. It passes over charts PowerPoint draws itself, very faint things, lines
and corners of a few pixels, and words that only move within their paragraph. Words
inside a picture count as part of the picture. “Not compared” in a note names
something in the file the check doesn't know; `compared: false` means that it
couldn't run at all; the command prints the reason. Neither stops the export. A
report without such notes doesn't replace looking.

## Charts

A drawn chart stays a drawing, so that it matches the browser. When the person
wants to change its numbers in PowerPoint, put them into a hidden table beside the
drawing. PowerPoint then draws its own chart from the table, with its own scale and
labels:

```html
<figure data-chart="column">
  <svg role="img" aria-label="…">…</svg>
  <table hidden>
    <tr><th></th><th style="color:#d1495b">2025</th><th style="color:#00798c">2026</th></tr>
    <tr><th>North</th><td>40 kg</td><td>50 kg</td></tr>
    <tr><th>South</th><td>30 kg</td><td>20 kg</td></tr>
  </table>
</figure>
```

Series run across, categories down, all in one unit. Give each series' heading cell
the color its series has in the drawing; in a pie or doughnut, which take one
series, each category's heading cell. Use ordinary numbers in the deck's language
with the same unit throughout. Keep negative values out of pies and doughnuts.
Put any other visible words in a caption above or below the drawing. Otherwise
the drawing stays a drawing. The exporter checks both the chart and its editable
worksheet against the table.

The types are `column`, `bar`, `line`, `area`,
`pie`, `doughnut`, `stacked-column`, `stacked-bar` and `stacked-area`.

## Look at it

```bash
python3 "$S/render_pptx.py" deck.pptx --out proof --expect-slides 11
```

Use the deck's real number of slides. This needs LibreOffice and Poppler, which
turn the file into one picture per slide.

Compare every slide with its browser twin: moved or missing things, a substituted
typeface, a table or label that broke, something in front that belongs behind. A
word can move to the next line, because PowerPoint spaces letters a little
differently; that matters only where the slide suffers from it. A good picture
doesn't prove the file is editable, so also check that text is text and tables are
tables: `native.slides` in the command's report counts both. Repair the HTML, not the PowerPoint, so the three files keep saying the
same thing.

LibreOffice is only a stand-in, and it draws some things worse than PowerPoint
does. If the person will work in PowerPoint and you can open the file there, change
a sentence in a copy, save it and reopen it. If you can't, say that nobody has
opened it in PowerPoint.

## Typefaces

The file carries fonts with TrueType outlines supplied by the deck if their license allows
editing with them. It names them `DS …`, so that PowerPoint doesn't take another
version from the computer. If a family comes in files for different ranges of
letters, one word can use several numbered faces of that family. PowerPoint for
Mac uses them; nobody has tried PowerPoint for Windows yet.

`fonts.notEmbedded` in the report names every typeface the file needs and doesn't
carry whole, with the reason. Tell the person. Without them PowerPoint substitutes
another, and lines break elsewhere. Don't install fonts or change Office settings
on their computer to hide it.

## Record it

Looked at every slide? Then [record the review](check-and-export.md#record-the-review)
of all three formats. Say there which typefaces the file needs and doesn't carry,
and in which program you opened it.
