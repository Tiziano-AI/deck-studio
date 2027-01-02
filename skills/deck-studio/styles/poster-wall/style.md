# Poster wall

A sunlit Italian street wall where every piece of news is pasted up on paper, over what was pasted before. The paper is the chart: its colour says whose it is, its length or its black border says how much, and where nothing is pasted, nobody is responsible.

**Wonderful for** change people must accept: mergers, closures, moves, votes, launches, corrected figures, public or internal notices, anything with two parties and one outcome. **Wrong for** a deck that must look discreet or high-tech, live dashboards, and tables beyond about 10 rows and 6 columns.

## The rules that make it work
- **Paper colour is a party.** Give each side one colour and keep it to the end (`--one` yellow, `--two` pink). White is the voice of the deck and whatever is new or shared. Blue and brick are ground, never a party. A third party: green `#a9cf9f`. Not cream: only very old paper yellows.
- **Black is weight, red happens once.** Ink is `--ink`. Red marks at most one figure or line on a slide.
- **Bodoni speaks, the gothic counts.** Headlines and names Bodoni 900, 56 px and up (38 in a table head). Reading text Bodoni 500 at 36 to 60 px, because its small letters are low, 800 for stress; no italic. Figures, years and facts to compare: Archivo ExtraCondensed 600 or 800, from 32 px. Sentence case, ranged left; only notices are centred.
- **Big words fill their sheet.** Set the word, measure it before turning it, multiply the size until about 40 px of paper is left each side ("Baruffa" 203 px, "Alta" 366 px, same width). The Bodoni has no kern after W, or for Tw: wrap that capital in `<span class="kern">`. Set tight, a word with g, p, q or y runs into the line below: give it more leading.
- **Hand-hung, not messy.** Turn title strips and the two opening bills up to 1.6 degrees, notices up to 0.5, chart strips up to 0.15, anything with a table on it or a level line 0. Neighbours lean different ways. Real paste holds it: no tape, pins, rounded corners or paper curls.
- **Light comes from the upper left, always.** Never mirror a picture or a shadow.

## How it is put together
- A bill is `.bill` with `--x --y --w --h --r --c`; inside it first `.stock` with `wrinkles.webp`, then the words. Give every bill a different `left`/`top` for the wrinkles, between 0 and minus (1920 - width) / (1080 - height), or the same crease shows twice.
- `.stock.page` is a sheet so close that its edges are off the slide. Use it for whatever must be studied. No more than half the slides show the wall; never three wall slides in a row.
- Mark every decorative layer `data-bleed`; put no filter, mask or blend on anything holding words.

| Picture | What it gives | How to vary it |
|---|---|---|
| `wall.jpg` | plaster with the ghosts of old bills | show it at 100 to 160 % and slide it; words may sit straight on it in ink from 34 px, away from the paper scraps |
| `wrinkles.webp` | creases for any paper colour, and for ink | crop it, never stretch it |
| `shade.webp` | olive-tree shadow, upper left, over words too | on two or three slides, over large type only |
| `torn.jpg` | five layers, newest left, oldest right | labels step down to the right with the tears; new count or colours: edit `LAYERS` in `source/torn.py`, which prints where words fit. No Python: leave a layer blank, or use overlapping bills |
| `ladder.webp` | work in progress, an ending, a start | right side, full height, once in a deck; keep words clear of it |

## Drawing evidence
- **Amounts:** strips from one straight left edge, one scale from zero, figure inside the end, and the bare wall beside it for what is missing. Put the headline in the corner the short strips leave.
- **How much something matters to people:** the black border, so many px a person on each side. The white inside stays the same size and level, so the facts line up across the wall. Print the number too. Works up to about 1:12; beyond that use strips.
- **A gap, a queue, a distance:** two bills to scale with bare plaster between them.
- **A table:** a real `<table>` over the page, with a strip of the party's paper under each party's column, white under the answer. Thick rules under the head and above the sum, thin between rows.
- **A line over time:** one white sheet cut to the line, as an SVG path on a blue page, its shadow the same path moved 11 px right and 9 down; then `wrinkles.webp` over it, then the words.

## Slides you won't find in the deck
- **Steps:** three to five bills, each pasted over the right edge of the one before and hung a little lower; big gothic numeral, day or name, one sentence.
- **One sentence:** one white strip running in from the left edge of a bare wall at 160 %, with the tree's shadow above it.
- **A correction:** leave the old figure printed and paste a small white slip with the new one over it, turned 1 degree. The check warns that the old figure is covered; that is right here, as long as both can be read.
- **Options:** two or three pages side by side, edge to edge, one giant word each, then the same three facts at the same height.
- **People or a quote:** the words on a bill in the speaker's colour, the name in gothic. A photo becomes a printed bill: square-cornered, in `.stock`, wrinkles on top.
- **Your subject's objects:** draw them in SVG like a linocut: solid ink shapes standing on one solid ground, windows and wheels cut out in the paper colour, white only for snow or light. No outlines, no icon set. If the object isn't part of the explanation, leave it out.

**A school, a bank, a hospital:** the yellow and pink go to the two sides (pupils and teachers, branch and head office, ward and clinic), the answer goes on white, and the wall slides stay as they are.

## What ruins it
- Black borders for people, jobs, illness or anything a listener may really mourn. They are for systems, habits and buildings. In a hospital, use strips.
- An Italian postcard: flags, Vespas, "Avviso!" for flavour. The wall is enough.
- Equal cards in a row, a bill for every bullet, more than four turned bills on a slide besides steps, torn edges as frames.
- Wrinkles stronger than here under reading text; words baked into a picture; a bill with nothing to announce.
