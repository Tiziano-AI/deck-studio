# Rendered QA

Rendered QA observes slide geometry, scaling, screenshot inventory, internal
clipping and hard microtype signals that source inspection cannot settle. It
judges only what the browser's own measurements make certain; whatever they
leave open is not judged and stays with the
[visual review](visual-acceptance.md) every slide gets. The result informs that
review; it does not establish overall readability or taste.

Run:

```bash
node <skill>/scripts/render_qa.mjs deck.html --out proof
```

The script writes:

```text
proof/
  report.json
  contact-sheet.html
  screenshots/
    desktop-slide-01.png
    phone-slide-01.png
    ...
```

## Pass criteria

- Desktop viewport is 1920x1080.
- Phone viewport renders the same fixed stage letterboxed or pillarboxed.
- Screenshot files contain bytes. This checks capture output exists; byte size
  does not establish visible content or image quality. Inspect the frames.
- Slide count is greater than zero.
- Exactly one slide is active at a time.
- Stage scale is finite and positive.
- `document.documentElement` and `body` have no scrollbars in screen mode.
- No visible element's bounding box exceeds the 1920x1080 slide bounds beyond a
  small tolerance, unless it sits inside a declared bleed.
- No line of an element's own text runs past the slide beyond the same
  tolerance, even from a box inside it (unwrapped text past its box, wrapped
  lines below a fixed-height box). A line counts to its line height, never
  below half the font size, so tight leading at an edge passes.
- No text-bearing element has internal scroll clipping such as
  `scrollHeight > clientHeight` or `scrollWidth > clientWidth` beyond tolerance
  on an axis whose CSS overflow can actually clip content. A box clipped to a
  pixel, the usual visually hidden label, is not counted, nor is its text.
- No direct text run falls below the hard microtype threshold.
- The report exposes warnings for near-microtype, overlapping text, covered
  text, dense slides (rendered words and characters, each counted once) and
  unloaded fonts.
- `contact-sheet.html` renders every captured slide screenshot for fast visual
  inspection.

## Declared bleeds

Mark a purely graphic element `data-bleed` to let it run past the slide. The
declaration exempts nothing when the element holds a form field, an embedded
document, a shadow root that page script can see, or text: a rendered text
node, `::before`, `::after` or list-marker text, or text inside an element
that a `<use>` or a `url(#id)` paint, marker, clip path, mask or filter in it
names. A reference into another file, or one QA cannot find by its `#id`,
counts as text; a `data:` URL counts as an image.

The report lists every honoured bleed as `bleedElements`, and the contact
sheet shows their count on the slide's card. Look at each one: QA does not
follow a reference inside a referenced element, and does not look into
images, canvases or closed shadow roots.

## What QA leaves to the eye

The text checks judge an element's own text only where the browser's line
boxes are a certain measure of what a viewer sees.

- **Text past the slide** is judged for rendered, upright, uniformly scaled
  HTML text with nothing between it and the slide that clips, masks, filters
  or contains paint. Rotated or skewed text, SVG text, text in a square box or
  directly in a `display: contents` element, list markers, `::before` and
  `::after` text and text in a shadow root are not judged.
- **Overlap** compares the own-text lines of elements not nested in each
  other. Upright HTML text counts to its line height, or to half its font size
  under `text-box-trim`; any other text, SVG text included, counts as its
  whole glyph boxes. Text set tighter than its glyphs can therefore overprint
  unwarned, and stacked SVG labels in a tall font can warn.
- **Covered text** means something outside the text's own ancestors and
  descendants is drawn above a point a quarter, half or three quarters along
  one of its lines and certainly hides it: an image, video or canvas (their
  transparent pixels count as cover), a box with an opaque `background-color`
  painted to its border box, or an SVG shape's opaque fill colour. Background
  images and gradients, pseudo-element paint, SVG strokes and `<use>` copies,
  covers that are translucent, masked, filtered or blended or sit inside such
  an element the text is not in, and text or covers set to
  `pointer-events: none` are not judged.

Rendered QA is a signal, not a perfect human design review. Pair it with the
composition guidance, visual acceptance, and a content-fidelity check against the
current semantic source or user lock. Screenshots can establish fit and visibility; they
do not by themselves prove that the renderer preserved the agreed message or
that the deck is tasteful enough to ship.

## Report interpretation

Schema v3 records SHA-256 and byte counts for the deck and local files actually
served during rendering, plus screenshots and the contact sheet. Paths are
relative to the deck/proof owners so packaging can preserve the report bytes.
The visual review binds this exact report digest. External render requests are
recorded but cannot be pinned by an immutable local release; localize/inline
those resources before release-bound QA. A source change during capture fails
the run rather than assigning old frames to new source bytes.

`proof/report.json` has `ok: false` when hard mechanical failures remain:

- `slide_bounds_overflow`, for an element past the slide outside any declared
  bleed, or one whose own text runs past it;
- `internal_clipping`;
- `hard_microtype`;
- inactive/ambiguous slide state;
- viewport scrollbars;
- zero-byte screenshot output.

Warnings are not automatically pass/fail. They are mandatory inputs to
`proof/visual-review.json`: the agent must decide whether the warning is
acceptable for the audience/mode or repair the deck and rerun QA.
