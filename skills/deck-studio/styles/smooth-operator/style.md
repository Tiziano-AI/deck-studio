# SmoothOperator.ai: who stands behind this?

**The idea.** We look straight down on a floor: people are small, and what they cast is long. A sentence somebody vouches for is held up by that person; one nobody vouches for is thin, above two empty footprints.
**Whose it is.** The house look of a real company, SmoothOperator.ai, for its own decks. Its wordmark (`images/`, one file per mode) stands once in a deck, twice at most, about 330 px wide on bare ground; never redrawn, recolored, cropped, leaned or animated.
**Wonderful for** answers and their sources, rules, duties, handovers, service, open questions. **Wrong for** deaths, accidents, layoffs and missing people (figures on the ground and empty footprints turn cruel); surveillance and staff monitoring (we look down on people); selling by beauty; maps; a deck where nobody may be named.

## Two modes
`data-theme="light"` or `"dark"` on `<html>`; nothing else changes. Light: a low sun, and things cast shadow; the default, for reading, print and lit rooms. Dark: a door stands open, and whoever stands in its light leaves a dark figure; for a big screen in a dim room. One mode per deck. Doorways are wider than shadows, so look at dark even if you show light.

## What must not change
- **Weight means backing.** 800: somebody named stands behind it, as you do behind your titles. 500–600: passages, facts, counts, proposals not yet accepted. **300: only an answer nobody stands behind, or a question about a duty nobody has**, from 28 px. Never thin for elegance.
- **Cyan is what answers**, or the one thing the title asks about: one per slide, or none. A person and the page they hold count as one. Mark the finding, not the failure, and never one of two sides that are still equal. Words on cyan are navy.
- **Orange is wrong or missing**, never a colleague: footprints, a shortfall, a stop line. Orange words are bold, on bare ground.
- **Whatever falls leans 12° to the upper right; words, tables and pictures stand upright.** Use `slab()`, `page()`, `inside()`. Grey and cyan are for large shapes, not for type or hairlines on light ground.
- Raleway, lining figures; Victor Mono only for references, file names, commands. Audience text from 31 px, labels from 28. Keep a number with its unit (`&nbsp;`). A cut-down font file may not be called Raleway.
- Space is floor. No cards, boxes, icons or glow.

## People
`s` is pixels per metre: 140–160 when people are the subject, 106 below two pages, never under 100, **one s per slide**. Leave roughly 3 × s above the feet, then look at the pose's real doorway in dark: a case, a dog or a raised arm needs more, up and to the right. `rank()` spaces a row; the one who answers gets more room. Never mirror, turn or stretch a figure: that moves the sun. Nobody is cut by the slide's edge. Choose a pose by what the person does (all 20, by name, in `source/more.jpg`), once per slide. Only the opening and the image may have people without names.
**Leave people out** when nobody decides, says or keeps something; when they'd be one icon per row; when more than nine would stand there; and for patients, pupils or debtors shown as a problem.

## Titles of any length
The opening's `<h1>` holds 48 characters, with `class="long"` 76, with `longer` 110. An `<h2>` holds 50, `long` 64, `longer` 130 on two lines. Anything longer is a paragraph: keep the claim, move the rest below. On the answer slide a claim is three lines of 27 characters. It carries its source's exceptions; if it doesn't fit with them, claim less.

## Evidence
- **Passages:** quoted exactly, up to 60 words, 33–36 px, in a page, reference below. Look at the last line and the lower margin; one word alone goes away with one pixel less. `held()` puts a person under the page, which lies over their hands.
- **Charts:** `chart()`, from zero, to scale, up to twelve values, sorted unless they have an order. Only a loss lies below the line. The title goes into whichever corner is really empty; if none is, use a normal heading, `.unit` and the default size, or `tall=480` with a target or a two-line title.
  A line to stay under or reach: `target=('under', .9)`; only the excess or the gap is orange. **All negative:** call it a loss, draw it upward, `bad=` for the one in the title. **Two years:** `(name, earlier, now)`, the earlier one pale. More series: a table or two slides.
- **Tables:** a band for each row with backing, bare floor for a row without. A cyan row only if the title speaks of it. Seven rows of 104 px, or nine of 76 at 28 px.
- **Photograph or screenshot:** straight and whole in a leaning page, `picture()`, its source below, its keeper beside it, or footprints if nobody knows. Cropped to the point, never tinted. Shown in `source/more.jpg`.

## A slide that isn't here
Ask first: who stands behind this, and what isn't covered?
**Steps or a timeline:** `way()`. The page goes only as far as somebody holds it; a stretch nobody holds stays bare floor with its length written on it. Number the days or hours above, cut where it changes, end at a stop line if it was stopped. **A share:** places on a line, footprints where nobody is. **A quote:** one page, one person. **A plan:** the table, with owners. **One number:** 116 px or more on bare floor. **An image:** one thing larger than the slide, one sentence, floor visible between its parts.
**A thing that isn't in the kit** needs no 3D program: draw its outline upright, in centimetres at true size, feet at 0,0, up is minus. Fill it black; if nobody can name it, choose another. `cutout()` lays it down: with `door=` a dark figure in the light, without it the light itself. If its foot shows, add a simple shape from above in `<g class="body">`. No outline works? A page, a line and footprints carry any subject.
**School, bank, hospital:** only the page, the name and the thing change. The room plan, kept by Otto Penhale; loan ratios under a line, no coins; "Give 20 mg within 4 hours." held up by the doctor who signed it, a drip stand, never a patient on the floor.

## What ruins it
Shadows leaning two ways. People as decoration. Bold on something nobody checked. Footprints without saying who could stand there. An invented name in a real deck: leave the footprints empty instead.
**To make a deck:** [start from the sample](../../references/styles.md#use-it), write your words in `deck.html`, draw your people, pages and charts with [the kit](source/README.md), look at both modes at full size.
