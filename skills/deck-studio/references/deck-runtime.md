# Building the HTML deck

One HTML page holds every slide at 1920×1080. A small runtime scales it to the
screen and handles keys, touch and the slide address. The PDF and the PowerPoint
are made from this page, so what you build here is what every recipient gets.

## Start

Copy the package's `runtime/` folder beside the deck, then write `deck.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>North Quay flood plan</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="runtime/deck-stage.css">
<style>
@font-face { font-family: "Deck Text"; src: url("fonts/deck-text.ttf"); }
:root { --stage-bg: black; --slide-bg: white; --slide-fg: black; }
.slide { padding: 96px 120px; font: 44px/1.3 "Deck Text", sans-serif; }
h1, h2 { margin: 0; font-size: 88px; line-height: 1.05; }
</style>
</head>
<body data-web-slides-studio data-viewing-distance="4">
<div class="deck-viewport">
  <main class="deck-stage" aria-live="polite">
    <section class="slide active" data-title="Opening">
      <h1>The quay floods from behind</h1>
    </section>
    <section class="slide" data-title="Depths">
      <h2>Two culverts carry most of the water</h2>
    </section>
  </main>
</div>
<script src="runtime/deck-stage.js"></script>
</body>
</html>
```

The colors, sizes and typeface are placeholders: your direction decides them.
`data-viewing-distance` says how many picture heights away the farthest reader is,
here in a meeting room, or says `alone`, and decides
[how large text must be](composition.md#density-and-type-size).
The script comes after the stage, because it looks for the slides as soon as it
runs. `--stage-bg` colors the area around the slide, `--slide-bg` and
`--slide-fg` the slide itself.

For one file that travels alone, put the stylesheet, script, fonts and images
inside the HTML. Otherwise deliver the whole folder.

When you change an existing deck, give it the package's current `runtime/` too: it
carries every repair since the deck was made.

## What the deck may load

**Everything a deck uses sits beside it or inside it.** Nothing comes from the
web: no hosted fonts, images, scripts or embedded sites. A deck must look the
same without a connection, and next year.

- Link files by relative path, inside the deck's folder. No symbolic links, no
  names starting with a dot, no absolute paths.
- Use HTML, CSS, JS, MJS, SVG, PNG, JPEG, WebP, GIF, AVIF, WOFF, WOFF2, TTF, OTF,
  MP4, WebM, MP3, WAV or PDF. Other types are refused, and so is any PowerPoint
  but the deck's own `deck.pptx`.
- Put data in the page or in an ordinary script. `fetch` is blocked, and a
  module script (`type="module"`, `import`) doesn't run when somebody opens the
  file from disk. The first check only warns about it.

## Rules for slides

- Keep `.deck-stage` and every `.slide` at 1920×1080. Slides sit on top of each
  other, one visible at a time; never hide one with `display: none`. The runtime
  positions them, and what is absolute inside a slide starts at its corner. A
  `position` of your own on `.slide` breaks the stack from the second slide on.
- Don't let content run past the slide or be cut by its box. A picture or shape
  that bleeds off the edge on purpose gets `data-bleed`, and holds no text.
- Every animation ends. One that repeats forever, or anything else that keeps
  moving, makes the whole capture fail. The state it ends in is what the PDF and
  the PowerPoint show.
- People open decks in Safari too, and the checks here run only in Chrome. Safari
  ignores `filter` on a canvas (a canvas shadow works), takes a second or more at
  every slide change when an SVG filter covers the whole slide, and may shrink a
  wide space the font doesn't have: use `&nbsp;` or a gap in the layout.
- SVG ids belong to the whole page. Give each marker, gradient, clip path or
  mask an id used once in the deck, and define it in the slide that uses it, or
  it disappears while its slide is hidden.
- Write words as HTML text, not as outlines, pictures or SVG text; make tables
  with `<table>` and lists with `<ul>` or `<ol>`. That is what stays editable in
  PowerPoint. Don't hold back a drawing for PowerPoint's sake, but give each
  thing somebody may want to move an `<svg>` of its own: one very intricate
  `<svg>` becomes one picture.
- Give each slide a heading. Its `h1`, or else its first `h2`, `h3` or
  `role="heading"`, becomes the slide's title in PowerPoint; a slide without one
  names itself in the section's `data-title`. Set `lang` on the page and on any
  passage in another language, and give images an `alt`, meaningful SVG a
  `role="img"` with an `aria-label`.

- Speaker notes go into `<aside class="notes" hidden>` inside their slide.
  PowerPoint shows them under the slide; the browser and the PDF don't show them.

What PowerPoint can't do like a browser, and how to ask for a chart with a data
sheet, is in [powerpoint.md](powerpoint.md).

## Presenting

Right arrow, Space and Page Down go forward; left arrow and Page Up go back;
Home and End jump to the ends. A slide number, with Enter to skip the short
wait, jumps to that slide; Escape cancels it. **R** restarts. On a touch screen,
swiping sideways or tapping the left or right third moves between slides, and
tapping the middle shows the controls, a small bar at the bottom that hides
itself. `deck.html#slide-7` opens on slide 7, and the browser's Back button works.

These keys leave links, buttons, fields and media on a slide alone. Don't build
your own navigation, or a button back to a gallery: the gallery adds one.

## From a script on the page

`window.WebSlidesStudio` has `current()`, `total()`, `goTo(index)`, `next()`,
`prev()`, `reset()` and `scaleStage()`. Indexes there start at 0; the counter and
the address start at 1. The stage sends `webslides:slidechange` with the current
and previous index, the total, the reason and the slide. Move between slides
through this interface rather than by changing classes.
