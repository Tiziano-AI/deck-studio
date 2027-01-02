# Check the deck, then export it

Read this before building the first real slide: it says what the tools refuse and
what only you can judge. Run everything from the deck's folder, with `S` set to
this package's `scripts` folder.

## Check and render

```bash
python3 "$S/validate_deck.py" deck.html
node "$S/render_qa.mjs" deck.html --out proof
```

The first reads the source: structure, every file its HTML and CSS name, whether
used or not, paths from your computer, names of secrets. A linked PDF or
PowerPoint that isn't there yet is only a warning. The second opens the deck in
the package's own browser and writes `proof/report.json`, one screenshot a slide
in `proof/screenshots/` and `proof/contact-sheet.html`.

`"ok": false` means something certain is wrong; the command's own summary says
what, on which slide.

| In the report | What to do |
| --- | --- |
| `runtime_not_ready` | Load `deck-stage.js` after the slides. |
| `external_resource`, `csp_…`, `failed_…_request`, `http_404_…` | Something comes from outside the deck, is missing or has a type decks can't use. |
| `page_javascript_error`, `browser_console_error` | Open the deck in a browser and read its console. |
| `failed_font`, `failed_image` | The file is damaged or isn't what its name says. |
| `continuous_animation_has_no_final_frame`, `render_frame_did_not_stabilize`, `render_readiness_timeout` | Something never stops moving or loading. |
| `slide_bounds_overflow` | An element, or its text, runs past the slide. If a picture is meant to, or a clip already hides that part of a drawing, mark it `data-bleed`. That works only on something without words: in a labelled drawing, mark the group that runs out. |
| `internal_clipping` | A box cuts off its own text. |
| `hard_microtype` | Text is under 16 px on the 1920-pixel slide. If it only imitates texture, not something to read, mark it `aria-hidden="true"` or `data-decorative`. |
| `stage_not_fitted`, `viewport_scrollbars`, `capture_slide_state_mismatch` | The deck's own CSS or script changes the stage or which slide shows. |
| `source_changed_during_rendering`, `empty_screenshot` | Save, then render again. |

Its `warnings` don't fail the check: text too small for the
[reader the page states](composition.md#density-and-type-size), one line for
each size, with the size this face would need; text that overlaps or is covered, letters a font lacks (every computer draws them in another one), letters
that no font here has (a box stands in the pictures and the PDF: bring a font that
has them), slides with more than 180 words or 1,200 characters, and fonts that
nothing uses. Look at each one and decide: repair it, or know why it is right for
this audience. Small text is right only where nobody has to read it from their
seat; stating a nearer reader than the real one hides it from you, not from them.

## Look

The report can't tell whether a slide is good, and it only judges what the
browser can measure for certain. It takes up to six words for a label, so it
misses a sentence split over several boxes. It does not judge contrast, whether rotated text runs out of its box or
something half transparent hides it, list markers, text made by `::before` and
`::after`, or what is inside an image or a canvas. Those are yours to see.

Open every screenshot at full size; the contact sheet is only for rhythm. Then
use the deck: arrow keys, every link and control it has, one slide opened by its
address (`#slide-3`). Without a browser at hand, drive the package's own from a
short script: `launchBrowser()` from `browser_runtime.mjs` takes nothing and
resolves to a Playwright browser. If you can't, say in the review that nobody has
used the deck. It is ready when all of this is true:

- It says what the source says. Nothing was dropped, strengthened or turned
  around, no slide contradicts another, and what the person locked is intact.
- Read in order, the headlines carry the argument to someone who has only the
  slides.
- Every slide shows its point first. Nothing is cut, covered or colliding, and
  nobody has to squint in the room, or at the desk, it is meant for.
- The rendered slides themselves, not only your description of them, show a look
  drawn from the subject, or the look the deck keeps, rather than one an
  unrelated deck could wear; and type, color, density and chrome serve the
  audience and the job.
- Figures are true to their numbers, with units, dates and sources where they
  matter.
- The copy is in the [register the source chose](communication.md#choose-the-register-first),
  and nothing [backstage](communication.md#keep-the-backstage-backstage) shows:
  no notes to the writer, no comments on the deck, no paths or process labels.
  A word like "evidence" or "review" is fine when it is the subject.

Repair the cause at its smallest place: split a slide, rebalance it, enlarge the
type, take away an ornament, or change the direction. If the meaning has to
change, change the source first, within what is yours to change. Then render and
look again. Don't hand over a fault as a known issue, and don't leave obvious
ones for the person to find. If you couldn't look at the slides, say so and call
the deck a candidate.

## Export the PDF

```bash
node "$S/export_pdf.mjs" deck.html deck.pdf --proof proof/pdf-report.json
```

Each page is a picture of the slide, so its text can't be searched, selected or
read by assistive technology. `--compact` makes a smaller file that isn't meant
for printing. A deck for a library needs the name `deck.pdf`; for local use,
choose any name now rather than renaming the file later, because the report
records it. Under another name it can't have a [recorded review](#record-the-review).
The export replaces its own earlier PDF, but not one that somebody has written
notes in or changed since: give the new one another name. Check that the page
count matches, and look at a page.

Send this PDF, not one printed from a browser: that one keeps its text, but a
Mac's Preview draws its shadows and blended colors wrong.

## Make the PowerPoint

[powerpoint.md](powerpoint.md) makes `deck.pptx` from the same page and says how
to check it.

## Record the review

When nothing is left to repair, start the record, before you look at `deck.html`,
`deck.pdf` and `deck.pptx` for the last time:

```bash
python3 "$S/review_deck.py" . --start
```

This writes `proof/visual-review.json` with the SHA-256 of the three reports,
which hold those of the deck, the PDF and the PowerPoint, and of every linked
file they don't cover. Now look at the three as they are, and fill in the fields
it left empty:

```json
{
  "reviewer": "Who looked, for example the agent and its model.",
  "verdict": "accepted",
  "inspected": ["html", "pdf", "pptx"],
  "look": "What the look takes from the subject, or which look the deck keeps.",
  "hardest_slide": "Which slide was hardest, why it is arranged this way, and what else you tried, if anything.",
  "tradeoff": "The strongest weakness that remains. A real one.",
  "unchecked": "What nobody has checked, for example PowerPoint for Windows."
}
```

Then `python3 "$S/review_deck.py" .` tells you whether the record is complete and
still holds. It holds for exactly those files: if one changes, delete the record,
start a new one and look again. A gallery's library refuses a deck without it. If
the person wanted fewer than three formats, there is no record: say in your answer
what you looked at.

If the review rests on more files of yours, put them in `proof/` first and name
each at the start with `--evidence proof/keys.txt`: PNG, JPEG, GIF or WebP, or
UTF-8 text such as `.txt`, `.md`, `.json`, `.csv` or `.log`. Keep paths, secrets
and private screens out of the record and its evidence: a published deck keeps
them.
