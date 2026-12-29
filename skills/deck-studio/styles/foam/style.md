# Foam

A lesson is a sheet of foam with something cut out of it, and the hole asks the question. The piece that fits is the answer, so people look for it before anyone explains.

**Wonderful for** lessons, training, budgets, rotas, schedules, fractions, grammar, rules with exceptions: anything where something is missing, left over, too long or exactly right. **Wrong for** grief, lay-offs and any subject where the missing piece is a person; for photographs, maps and brand films; for a talk that has no question in it.

## Start
In `deck.html` keep the styles above `/* 1 */` and both scripts, and replace the slides. In the HTML nothing is a picture except the grain of the foam: a script at the end of the page cuts every hole and piece from its own width, height and words. For each slide, decide first what is missing. If nothing is, set plain type on a sheet. Text with the class `at` never wraps: break it with `<br>`.

```html
<section class="slide sky" id="s1" data-title="Which bottle fits?">
  <h2 class="at" style="left:96px;top:60px;font-size:112px;line-height:112px">Which bottle fits?</h2>
  <div class="hole" data-hole="A" style="left:96px;top:300px;width:900px;height:124px;font-size:56px;padding-top:15px;--across:120px">?</div>
  <div class="piece loose" data-home="A" style="left:96px;top:560px;width:900px;height:124px;font-size:56px">750 ml</div>
  <div class="piece loose" style="left:96px;top:790px;width:1200px;height:124px;font-size:56px">1 litre</div>
</section>
```
Here 1.2 px are one millilitre and a mark is 100 ml. The first piece seats itself on a tap, on Enter or when dragged; the second has no `data-home` and never fits.

## Rules
- **Cut to scale, or cut alike.** If size is the answer (days, euros, minutes, areas), choose px per unit once per slide and give hole, piece and remainder that same scale. If the answer is a word, make all holes equally long, because length gives the word away. Then add one piece too many of each kind.
- **The ends carry the rule.** `data-ends="square"`, `"round"` or `"point"` says what kind of answer belongs there: number or word, *habe* or *bin*. Say it on the slide.
- **Orange is the piece in question.** Sky, white and yellow pieces are settled. So orange never marks a heading, a button or a favourite. Words on orange are ink; white on it is too faint (2.8 to 1).
- **Sheets:** yellow asks, white is for reading and tables, sky for measuring, navy for one statement or the end. On navy the floor of a hole is yellow; the script and styles swap the words to ink.
- **Type:** Gabarito 900 for headings (96 to 178 px) and for everything on foam; 400 for sentences, 40/56 px, never under 30. There is no 700. There is no true italic; `<i>` slants the letters, which is good enough for *x*. It lacks Δ, α, β, θ, ✓ and †.
- **Space:** 96 px at the left. A piece needs its `--thick` plus 20 px free below, and its shadow reaches roughly twice `--thick` down and right: keep words clear. In a hole, push the words down by three quarters of `--deep` so they stand in the middle of the floor. Under 90 px high, add the class `small`.
- **Loose lies crooked, settled lies straight.** Tilt loose pieces 2° to 5°, a single small one up to 9°. Never tilt a seated piece, or one that lies beside a hole to be compared with it.
- **First the hole, then the piece.** With `data-home`, give print and PowerPoint a second slide since nothing moves. Copy the question, give the copy its own `id` (and its CSS), add `data-solved` to the section, and change the heading to the answer.

## Evidence
- **Values:** holes standing on one line, `--down` sets px between marks from the bottom (`--across` from the left). Say how much one step is and write the number in the hole. **Too much, too little:** hole above, piece below, same left edge, a dashed line where the hole ends. Give that piece `--ease:0px`; otherwise it is drawn 4 px smaller on every side, so that it can go in.
- **Parts of a whole:** seated pieces side by side, the last place a hole. A piece with `in` cuts its own hole; don't put another under it.
- **Counts and calendars:** use `<ol class="cells cut">` with uniform `grid:` tracks in px: the script reads the first width and height. Choose the type size; cells centre their words. `<li class="out">` cuts a hole and puts its words on the floor in `--word`. Replace `cut` with `piece` to trace the joint outline of the cells present. Omit the last ones or use `grid-column-start` for notches; `apart` separates the cells.
- **Tables** stay real tables on a bare white sheet. Only one column is foam, and at most one row asks.
- **A course over time:** one hole with `data-path`, its lower edge flat and its upper edge the curve. Up to about twelve points; a finer series is a line chart in ink on white.

## Slides that aren't here
**A process:** seated `point` pieces in a row, the forgotten step a hole; each begins a fifth of its height before the last one ends. **A quotation:** navy, white words at 100 px, the one word that matters a hole or an orange piece. **Agenda:** seated pieces; the next one stands out loose. **A thing** (leaf, key, house): one closed outline in `data-path`, in the element's own px. Fill it black first: if you can't name it, use a plain slab with its name on it. You never need 3D or an image model. If a photograph is the evidence, show it bare on a white sheet, not in a hole.

## One slide, three places
The mismatch (a hole, a piece that is too long, slivers that add up) is redrawn three ways in `source/more-lessons.html`. **School:** yellow; a 45-minute lesson, a 50-minute plan, 32 px a minute; nine slivers are a lesson. **Bank:** white, everything level, nothing to move; €1,200 to spare, €1,320 to pay, 1.25 px a euro; ten slivers are a month. **Hospital:** sky; here the piece is too short, so the finding is a hole: four seated shifts of 8 hours in a night of 36, 45 px an hour, one orange piece for the hours still to be found. Name the hours, never a colleague, as what is missing.

## What ruins it
White glints and bevels (it turns to plastic). Thumb notches (it turns to batteries). Brown or grey shadows on yellow. A hole that is only roughly right: measure width ÷ px per unit before you hand over. A hole for decoration. Sentences on pieces: three words at most. More than eight loose pieces. A wrong answer in the lesson itself: solve it with a script, and have the language checked by someone who speaks it.
