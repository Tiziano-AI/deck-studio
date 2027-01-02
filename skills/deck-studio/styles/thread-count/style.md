# Thread count

A tartan is nothing but a list of thread counts, so any whole can become a cloth: one thread is one person, pound, lesson or bed, and the stripe that dominates the cloth is the thing that dominates the whole. The same wool then does every other job in the deck: one yarn is one case, turns on a card are a bar, loose threads are a survey, yarns under a table row are what that row holds.

**Wonderful for** anything that adds up to a whole people belong to: a team's week, a budget, a town, a class, a ward, a before and after, a vote. **Wrong for** rates that don't add up, long time series, more than six parts at once, and news somebody will find cruel to see made cosy.

## Choose the unit first
- One thread = one real thing, said in words on the second slide at the latest. Aim for 60 to 200 threads. For money or percentages take 100 threads and round so they still add up.
- The upright threads (warp) carry the count. The rows across (weft) only make it cloth: choose them for looks and never put a number on them.
- One cloth is the whole, once, from edge to edge. **Don't mirror or repeat it when numbers are attached.** Two cloths on one slide use the same `data-thread`, so the smaller whole is a narrower cloth.
- Order the stripes the same way on every slide. Under three threads a stripe disappears: merge it, or wind a card.

## Colour, type, space
- A dye (`--gold --red --green --navy`) is one kind of thing for the whole deck. Name the four you need, or pass any hex. Keep one light, one hot, two deep, and check they differ in lightness as well as hue.
- Grounds are never dyes: heather for pictures, moor for a chart that should glow, pale for diagrams, undyed wool once, for the table. For another client change the family (grey-green ground with teal, orange, plum and blue suits a bank) by setting `--heather` on the slide. Set `--nap:.42` on light grounds or they look like plaster.
- Bevan for headlines, numbers and sewn labels, 56 px and up, tracking near zero because its serifs should almost touch. Zilla Slab 500 and 700 for the rest: 37 px to read, because its small letters are low, and 28 for labels; `"lnum","tnum"` in tables. Rockwell is a CSS fallback. For PowerPoint check `fonts.notEmbedded` in the export report and look for substitutions in the proof.
- Edges at 72 px. Cloth bleeds off the slide; words never do. Let the ground be empty.
- Words stand on plain ground, right under their own tassels, or on a sewn label (`.tab`). Labels are for a name, a year or one sentence. Don't put a table or a paragraph on one.

## The drawings
Keep the common CSS through the `.tab` rules (faces, dyes, grounds, SVG placement and overflow), the fonts and images it uses, and the weave script at the end of `deck.html`. Each drawing is an empty `<svg>` with its counts written on it; change the numbers and it is rewoven. Lists read `"gold 5, red 31"` or `"#1d6f64 41, #d9822b 22"`.

| To show | Write | Size |
|---|---|---|
| Parts of a whole | `data-cloth data-thread="6" data-warp data-weft`, plus `data-fringe` | width = threads × `data-thread`; fringe hangs 22 threads below |
| Parts, countable | `data-strung data-thread data-warp`, dark behind it | same; from about 9 px a thread people can count |
| Amounts against a limit | `data-wind="4" data-room="24" data-turn="22" data-dye` | width ≈ 9.67 × turn, height = (room + 3.2) × turn, in px |
| One case, or a key | `data-strand data-dye` | yarn is 0.45 of the height |
| What a table row holds | `data-rules data-thread data-pitch data-rows="gold 2, red 2; gold 3"` | behind a real table; pitch = row height |
| Who goes where | `data-draft data-groups="…; …" data-base data-pitch data-gap` | base = already there; write `gold 0` for nobody |

- If several SVGs make one figure, give the first `role="img"` and one `aria-label` for the whole. Mark continuations `aria-hidden="true"` so the picture description doesn’t repeat.
- **A big weave** (12 px a thread and up) switches to the close-up wool by itself. That is how the cover shows all 88 people.
- **A word with a yarn through it**: the same `data-strand` twice, below and above the heading. `data-over="x width, …"` lists where it passes in front, `data-under` where a letter shades it. Measure the letters, start and stop in the gaps, and use a short word with upright stems.
- **Columns of text**: make the column widths the vote, the budget or the hours, and let the loose threads below prove it.

## Slides that aren't here
- *School:* a card for each subject, a turn for each lesson, a notch for each period it could have. *Bank:* 100 threads, where each £100 goes. *Hospital:* `data-draft` from three wards to four places. All three were tried with this script and no new picture.
- *Plan or timeline:* one long strand across the slide with sewn labels hung on it at true distances. *Loss:* put the ground colour in the warp where the threads were. *Eight teams:* eight narrow cloths in a row, one `data-thread` for all. *Quote:* one strand, one sentence, a lot of ground.
- *Trend, rate, minus sign:* draw a plain SVG line or bar in a dye on plain ground. Don't force it into wool.
- *Your subject's own objects:* leave them out, or use the client's photograph with straight edges and one sewn label. The shuttle is the only prop, and it means "not decided yet". Cloth alone is enough.

## What ruins it
- Tartan as wallpaper: a cloth whose stripes count nothing. Every slide a cloth: here it is three of eight.
- Kilts, thistles, clan names, buttons, wooden backgrounds, a serif italic.
- Tassels treated as a unit. They tie about six ends each and never cross two stripes; the stripe is the measure.
- Numbers floating between cloths, cream cards laid over cloth, text over twill, filters or blends on anything with words in it.
