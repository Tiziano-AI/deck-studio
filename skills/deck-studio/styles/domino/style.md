# Domino

Things that depend on each other, drawn as a domino floor: a named block is one thing, a small piece is one unit of time, and a painted arrow shows who takes whom down. You see at once what fell, what stands and where a gap would have stopped it, and every number on the slide can be counted off the floor.

**Wonderful for** an outage, a supply chain, a project's delays, a rule's consequences, a discharge from hospital: anything where one late or broken thing reaches others. **Wrong for** a plain ranking, a budget, a process with no failure in it, and events in which people were hurt. Beyond 20 blocks or two crossing runs, show one branch per slide.

## Decide the code first, then never change it
- **A block with a name is one thing** (a service, a team, a form). Unnamed blocks appear only where things are counted.
- **A small piece is one unit of time**: a minute, a day, a week. Say which on the second slide. Three to 24 pieces to a link; pick the unit so they fit. The cover obeys too: its 15 pieces are the 15 minutes.
- **The arrow runs from a thing to the one that needs it.** If B can't work without A, write `A > B`.
- White stands. Orange (`--down`) fell. Yellow (`--gap`) is floor we keep empty, and marks only that. No other colour means anything.

## Laying a floor (no 3D program)
Copy the style block and the script at the end of `deck.html`. Write names and links; the script draws, works out what falls and when, and bends each run until its pieces fit.
```html
<div class="floor" id="ward" data-minute="30" data-block="120" data-falls="Scan" data-gaps="Pharmacy > Transport 3-6"
     data-links="Scan > Report 4; Report > Pharmacy 6; Pharmacy > Transport 9 br">
  <b style="left:170px;top:560px">Scan</b> … </div>
```
- `left` and `top` are where the middle of the block's front edge stands on the slide. `data-minute` is the room for one piece (24 for 20 blocks, 32 to 44 for three to seven), `data-block` the block's height (about four times that). The name's `font-size` is about a third of `data-block`.
- After the number: side it leaves, side it enters (`l r t b`), then two shifts in px if runs crowd: `Checkout > Card 8 tl 60 0`. Leave without letters if the blocks face each other. From three runs on, send them out of different sides.
- `data-falls` is what fails first. `data-at="9"` freezes the fall after nine units, with a piece caught mid-air. `data-gaps` takes out pieces 3 to 6. Take at least four, because a fallen piece is 2.4 pieces long; from a link of four or five take them all. On a run going up or down the slide leave one or two pieces at each end, or they hide the yellow. Nothing behind a gap falls.
- **Put `data-check` on `<body>` while you work.** Each floor then prints how many fell, in what order and when, and which blocks to move by how much. Take it off at the end. Write counts as `<span data-n="down ward">four</span>`: the script puts in the true one.
- In a row, blocks need this much room between them: pieces × `data-minute` + 2 × `data-minute` + a third of `data-block`.

| To show | Write |
|---|---|
| A length of time, or a bar chart of it | `<svg data-run="17" data-of="31" data-minute="36" data-size="30" data-fell="1" width height>`; the strip is `data-of` long |
| Who fell when | one `data-run` a row, `data-lead` = its start × `data-minute`, `data-arrow`, the name after its tip |
| A count of things | `<svg data-tally="4 down, 7 up" data-step="34" width height>`, inside a real table |
| A big curve | `data-run="15" data-bare data-path="M… C…"`; the pieces share the path out. If a drawing runs off the slide on purpose, add `data-bleed` |

Compare lengths with standing pieces. A fallen last piece reaches past its own minute.

## Type, colour, space
- Gabarito: 600 for headlines and names, 500 for reading, never under 28 px. **Words are dark ink, never white:** white belongs to the pieces. On `.night` they are pale lilac.
- One idea in the headline, 88 px, no line above it. It may lie on a block or in a gap. What you ask for at the end is as large as the headline.
- Lilac floor for pictures, `.pale` for a table, `.night` once for the turning point, yellow for the side of the argument that leaves a gap.
- Another client: change `--floor` and the slide's background, `--lane` (a little darker), `--shade` and `--shadow` (very dark, same hue) and `--ink`. Tried: teal `#7fd0c4 #62b8ab #0b3f4a`, ink `#062b33`; blue-grey `#9fb9d6 #83a1c4 #10264a`, ink `#0f2342`. A pale floor swallows the white pieces.
- Text stands on bare floor beside its block. Leave a piece's height free around a run.

## Slides that aren't here
- *Hospital:* blocks are steps, a piece is an hour, the gap is the drug that is ready the day before. *Bank:* blocks are departments, a piece is a week, one row each by start. *School:* a floor of five, "no coach, no trip". All three were tried with this script.
- *Before and after:* the same floor twice, with and without `data-gaps`. *Agenda, quote:* one standing run along the bottom edge, words above. *Trend, share, money:* a plain line or bar in ink and orange. Don't build them of pieces.
- *Your subject's own objects:* leave them out. A name on a block is enough. In a program that can't run the script, use the loose pieces in `images/`: scale them, never turn or mirror them. `source/README.md` says how to write them in other colours.

## What ruins it
A row that counts nothing. An arrow drawn from the one that needs to the one it needs. Yellow around pieces that aren't gone. White headlines. Shadows longer than here. A long name: two short words at most.
