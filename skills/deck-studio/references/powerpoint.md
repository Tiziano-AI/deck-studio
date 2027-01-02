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
filters, several shadows on one thing, a radial or layered gradient inside letters,
vertical writing and moving parts, of which only the last state remains. Links to
web pages, email addresses and other slides stay; any other, such as a phone
number, becomes plain text that still looks like a link.

A number after an element, such as `(input 3)`, counts that kind of element on
the slide in HTML order. A piece of a drawing has its place there instead. Of more
than ten elements, a note names eight and counts the rest.

In Arabic or Hebrew text, compare the order of numbers, letters and signs. Where
PowerPoint turns a piece such as “4B” round, wrap it in `<span dir="ltr">` and convert
again. Where another font stands in, check the space between labels.

The command also draws the finished file again in the browser and compares it with
the page. A difference it finds becomes a note as well, whatever its cause, with the
element and its place in the slide's 1920 × 1080 pixels:
“Much lighter in the PowerPoint”, `<div.card> "Uptime" at 200,300 (700×300)`. If a
note already names that loss for the element, the finding stands there under `seen`.
Look at each place. Hidden or unreadable words always need a repair.

It draws by PowerPoint's rules, as far as they are known, but it isn't PowerPoint.
It can't see an arrow that PowerPoint turns into an emoji, a typeface it replaces, a
line it breaks elsewhere or a double underline that closes up under small type. It
passes over charts PowerPoint draws itself, very faint things, lines and corners of
a few pixels, and words that only move within their paragraph. Words inside a
picture count as part of the picture. “Not compared” in a note names something in
the file the check doesn't know; `compared: false` means that it couldn't run at
all; the command prints the reason. Neither stops the export. Pages with effects it
hadn't met before have shown losses that neither the converter nor this check named,
so a report without notes doesn't replace looking at every slide.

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
series, each category's heading cell. Write numbers as the deck's `lang` does, `4.8`
in English and `4,8` in Italian, with the same unit throughout. `1,125` is 1125 in
one and 1.125 in the other, so a translated deck needs its table translated too; the
report says how it read such a number. In PowerPoint, the
settings of the computer decide between point and comma, so an Italian chart shows
`4.8` on an English one. Keep negative values out of pies and doughnuts. In the
drawing, show only the table's names and, in a pie, a doughnut or a plain column or
bar chart with one series and room for the numbers, its values; every other chart
gets a scale from PowerPoint instead. Everything else, such as the numbers along an
axis, its title or a remark, goes into a caption above or below. Otherwise the
drawing stays a drawing, and the report names the word or number in the way. A panel
drawn inside the `<svg>` goes with the drawing: give the `<figure>` a background or
border instead. The exporter checks both the chart and its editable worksheet
against the table. PowerPoint for Mac sets the legend and the categories in a
typeface of its own if the deck's travels in the file.

The types are `column`, `bar`, `line`, `area`,
`pie`, `doughnut`, `stacked-column`, `stacked-bar` and `stacked-area`.

PowerPoint's scale starts at 0 unless a value is negative, so a line that climbs
from 99.1 to 99.4 % on the slide lies flat there. If the drawing shows another range,
name its two ends on the figure, written like the table's numbers:

```html
<figure data-chart="line" data-min="99" data-max="100">
```

Tell readers of the HTML and PDF that range too, for instance in a caption: “The scale
runs from 99 to 100 %”. The report says where each chart's scale starts and ends.

If somebody will add later months in PowerPoint, give those months rows with empty
cells now. They only have to fill them in.

## Look at it

```bash
python3 "$S/render_pptx.py" deck.pptx --out proof --expect-slides 11
```

Use the deck's real number of slides. This needs LibreOffice and Poppler, which
turn the file into one picture per slide.

Compare every slide with its browser twin: moved or missing things, a substituted
typeface, a table or label that broke, a chart on another scale, something in front
that belongs behind. A word can move to the next line, because PowerPoint spaces
letters a little differently; that matters only where the slide suffers from it. A
good picture doesn't prove the file is editable, so also check that text is text and
tables are tables: `objects` under each slide of the export's report counts both.
Repair the HTML, not the PowerPoint, so the three files keep saying the same thing.

LibreOffice is only a stand-in, and it draws some things worse than PowerPoint
does. If you can open the file in PowerPoint, look at every slide there too. If the
person will work in it, also change a sentence in a copy, save it and reopen it. If
you can't, say that nobody has opened it in PowerPoint.

Some things behave differently from slides made by hand; tell whoever will edit them:

- A highlight within a line, and a colored or thick line through words, are shapes of
  their own: they stay where they are when the words around them change.
- Words that only just fitted keep their line breaks, so a longer sentence there runs on
  until somebody makes the box wider and turns on wrapping.
- A chart's data sheet holds its numbers without the unit: for 1.4 % type `1.4`. With
  the sign it becomes 0.014. A scale whose ends you named doesn't grow with new numbers.
- A cropped picture is whole in the file, as it is in the HTML, and anybody can uncover
  the rest. If that must stay private, put in a picture that ends where the crop does.
- A date, logo or page number that repeats is an object of its own on every slide, not
  part of a master, so it is changed on each.
- The box, words and icons of a card can be separate objects: select them all before
  moving one. If somebody will move cards often, give each `role="group"` and
  `isolation: isolate` in the HTML, and it becomes one group.

## Typefaces

The file carries fonts with TrueType outlines supplied by the deck if their license allows
editing with them. It names them `DS …`, so that PowerPoint doesn't take another
version from the computer. If a family comes in files for different ranges of
letters, one word can use several numbered faces of that family. PowerPoint for
Mac uses them; nobody has tried PowerPoint for Windows yet.

If a deck is opened again on a Mac, or right after another with the same typefaces,
PowerPoint can show some words in a different one. The file is fine: quit PowerPoint
and open it again. Do that before you judge a deck there, and tell whoever will
work with it on a Mac.

`fonts.notEmbedded` in the report names every typeface the file needs and doesn't
carry whole, with the reason. Tell the person. Without them PowerPoint substitutes
another, and lines break elsewhere. Don't install fonts or change Office settings
on their computer to hide it.

## Record it

When nothing is left to repair, [record the review](check-and-export.md#record-the-review)
of all three formats. Say there which typefaces the file needs and doesn't carry,
and in which program you opened it.
