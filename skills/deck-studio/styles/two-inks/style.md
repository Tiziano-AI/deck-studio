# Two inks on yellow paper

The whole deck is printed with two inks on yellow paper, so there are four colors and no fifth: paper, red, green, and night, which is what happens where both inks land. Light is never drawn; it is the paper nobody printed.

**Wonderful for** anything with people, food, streets, music, making, campaigning, local evidence, before and after, "with and without". It argues loudly and can be funny. **Wrong for** grief, medical or legal gravity, photography-led stories, brand decks that need their own colors, and anything with more than two series on most slides.

## The rules that make it work

- **Color is arithmetic.** Red is one thing, green is the other, night is both, paper is neither. In evidence, decide what each ink stands for and keep it for the deck: here green is September, red is October, so night is the smaller count and bare red is the gain. A loss shows as bare green without anyone choosing it.
- **Give each slide one ground.** Night, red, green or paper, full bleed. Change it with the argument, not in rotation. Two paper slides in a row need different structures.
- **Only light is round.** Lamps, hubs and data points are true circles of bare paper. Everything else is cut with a straight blade: a curve is 7 to 13 uneven facets, a long edge bows once by 2 px, corners miss by about 2 px. No border radius, no smooth curves, no drop shadows.
- **One misregister per sheet.** The red plate slips 4 to 7 px in one direction for the whole slide, drawing and lettering together. Fringes show only where two inks meet a shared edge, so paper letters on a red or green ground have none (`paper`); on night they do (`knock`), and so does night lettering on paper (`both`).
- **Small type prints from one plate.** Under about 90 px, no fringe: green on paper, paper on night or green, night on red. Paper on red only at display size.

## Type

- **Nightstall** is drawn for this style: each letter is a block of paper with as little cut away as possible. It has capitals only (lowercase types the same letters) and three cuts of every glyph that rotate by themselves, so keep contextual alternates on and tracking at 0.
- **Under about 110 px use Nightstall Small** (`small`): the same letters with wider openings and more air, so 22:15 and 88 stay open from the back row. It serves signs, times, gains and margin heads down to 34 px. Never set it large; the tight cuts are the voice.
- **Fill the line by choosing the width, not by spacing.** Try Wide, Regular, then Narrow, and set the size so the line runs from margin to margin (60 to 1860). Stack lines with 20 to 30 px between them. One line of six to nine letters can be 370 px tall.
- **Sansita** Bold is the reading face, 34 to 56 px. Regular is for one desk note on paper, 30 px. Its figures are already tabular.

## Evidence

- Overlap two series with `or` and `ot`, on paper, from one baseline. Label the dark base and the red gain (or green loss); put the difference in the title. Equal amounts need not be the same people or events. Claim shared observations only if you know they match. Never put a third series in; use a table or small sheets.
- Label areas inside themselves. Scale lines are green on paper and bare paper across ink.
- Counts are lamps: lit is a paper circle with a red then a paper halftone around it, unlit is a small green cut shape. Every lamp is one real thing, so check the number of both.
- Tables are single-plate green on paper, hairlines cut by hand. Start at 34 px in 55 px rows for a dense table; with fewer rows or a distant audience, enlarge both type and spacing. Each row reads as one sentence from left to right: name, before, bar, after, difference. Only the difference uses Nightstall Small. A margin story stands level with the row it is about.
- A chain starts at the left with its cause, whatever that does to the clock: the bus is first, and every later caption begins with "So". Never write "start here".
- Tone is always dots. Stack red dots wide and paper dots narrower for a glow; use night dots on red for dusk. Inside `<g class="dots r">` (or `p`, `t`, `n`) draw the tone in black, its opacity saying how much the dots cover, and end the group with the slide's `-screen`. Keep dots out from behind reading text.

## A slide that isn't here

1. Find the thing in *your* subject that people would recognize as a silhouette, and let it do the slide's work: here a bus tows, a flyer loses tabs, letters are the stalls. Do not carry the bus or awnings into another subject.
2. Pick the ground, then draw back to front in `p r t n`. Put the largest shape off the edge of the sheet.
3. Give every person a job for each hand, one leg that carries the weight and one that doesn't, and a coat that leans; then pair them up. `source/people.py` draws fourteen such poses in any inks. Give people one garment color each, heads and hair in another ink, and night against light. Nobody gets a natural skin color. On a red object, dress them in green or night; on green, never in green. In a crowd, keep the back row all night and the front row red and green.
4. Quote: speaker's cut-out at one side, words filling the rest in Regular. Section: one word at full height with one cut-out standing in it. Process: objects tied along a ground line drawn to scale. Agenda: price cards, uneven in width, on night. Photo: reduce it to two halftone plates; never place it in full color.
5. Copy a whole `<section>`, change its id prefix everywhere, and keep `<defs>` with its slide. Give the drawing no filter and no mask: Safari works them out again at every slide change, and the presenter waits.

## What ruins it

White, black, grey or a third ink; tints made with opacity instead of dots; textures or fringes added to one element because it looks bare; rounded cards; equal boxes; centered small headings; an orphan border; type set small in the middle of a big ground; cute props that carry no meaning; a cut-out repeated identically (redraw its corners, flip it, change its inks).

Keep the bundled fonts and their `@font-face` rules together. The PowerPoint export embeds the faces it uses; check `fonts.notEmbedded` in its report and look for substitutions in the proof. Headline fringes and specks may print more simply.
