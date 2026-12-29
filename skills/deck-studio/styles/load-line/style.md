# Load line

A ship's side says how much she may carry: marks painted on the steel, and the sea standing wherever today's weight has put it.
Here the sea is a quantity, the marks are its limits, and the distance between them is what the room came to see.

**Wonderful for** anything that fills up towards a limit: debt, caseload, bookings, classes, stock, heat, hours, budgets. Serious money, boards, votes.
**Wrong for** a story with no limit in it, and for one where more is better (savings, exam results): a high sea always reads as danger. Never for drowning, migration or an accident at sea.

## Before you draw
Name three things: what rises, what limits it, and what moves the limit. `deck.html` has debt, the bank's limit at three rates, and earnings.
- School: pupils on the roll; what the staircases, the kitchen and the timetable each allow; opening the second stair.
- Bank: money lent; the most its capital allows in a fair, a poor and a terrible year; profit kept back.
- Hospital: patients on the ward tonight; how many five, four or three nurses can look after safely; the rota.
Write the limits in the audience's words ("with four nurses"), never as ship's codes (S, W, WNA).

## Rules that make it work
- **Color is position.** Navy is above the limit, the normal state. Red begins at the limit in force and runs down to the sea, so a thin red band means little room. Teal is over the limit or under water. Away from the hull, red marks the one item under discussion. White paint is for words and marks; on white steel they turn navy. Yellow rope is a line to follow with the eye, on one slide at most. No sixth color.
- **Marks are exact.** The foot of a draught figure (`.dm`) stands on its value; the upper edge of a stroke is its value. Write the scale in a comment (£1m = 88 px) and place everything from it. A post ends flush with its last stroke; leave 24 px between a mark's name and its amount. ▼ touches the level and its label stays dry, above the water.
- **Water at most three times in eight slides**, and never two in a row. By the third slide show dry steel. Plain paint carries the rest.
- **Type** is Archivo in three static cuts: Expanded ExtraBold for headings (76 to 166 px) and figures, SemiExpanded SemiBold for reading (32 to 36 px, never under 28), SemiExpanded ExtraBold for names. Sentence case, set left, tight. No small capitals, kickers or footers.
- **Welds are the grid.** Put `--z:1.5; --sx; --sy` on the slide and every coat on it shows the same steel. Seams then lie at y 457 + sy and 1243 + sy; at x 757 + sx and 2580 + sx above the first of these, x 183 + sx and 2028 + sx below it. (sx runs from 0 to −960, sy from 0 to −540.) Choose them so a weld falls between columns, bars or blocks. It may pass behind lettering over 70 px, never behind text. `plate-white-close.webp` has one weld down the middle and one at y 677: two columns, ready made.
- **Paint wears only on big lettering.** Lay `wear-navy` or `wear-red`, whichever matches the paint beneath, over it at exactly the plate's size and place: in a `.coat`, that happens by itself. Leave text and figures people must read clean.

## The pieces
- `.coat`: a window on a plate. Set `--x --y --w --h`; the steel stays put and the welds run on from paint to paint. Two coats make a paint line at any height.
- The sea: set `--level` on the slide; `.wet`, `.sea` and `sea-edge.webp` follow. Below it use the **navy** plate, because red under teal turns to mud. Leave `.wet` out against the sky. If the level is already over the limit there is no red: navy goes straight into the sea, and the mark in force is the first thing under water. Words and marks under water go on top of the sea in `--wet`, sharp and still.
- `bow-navy`, `bow-red`: one ship head-on, cut out, 960 × 1080, stem at x 480, waterline y 690, deck y 330, keel y 962. Crop red against navy at the limit. For three or four options scale the tile, the level and the px per unit together.
- `riding-high.webp`: dawn, a ship that has unloaded. Words go in the sky, x 1100 to 1860, y 60 to 560. It shows no amount, so it fits any relief. Use it once.

## Slides you'll need that aren't here
- **A value over time:** the navy plate, one teal block per month (the sea's gradient, no picture) standing at its level, and a single white stroke across them all for the limit. Leave red out here: painted into the room that is left, it makes the calm months shout and the overfull ones whisper. Set the figures at the foot, over the month names: at the tops they hit the stroke.
- **Eight values:** Bars are coats of navy on white steel, touching, zero at the foot of the slide. If the shortest is under 130 px, put its name above it.
- **Any table with a pass mark:** Sort by the last column, put the red line where the limit falls, teal below. Include "do nothing" as a row.
- **How a limit is worked out:** the three scales on the hull calculate c = b ÷ (3a). For any other product or ratio keep three log scales: in the middle, at half the pitch, the quantity that equals the other two multiplied. Check two known cases with a ruler. For a sum use plain scales. If you can't check it, write the sum large on dry steel instead.
- **Steps or dates:** one white stroke across the plate with a post down at each date, lettered like draught marks. The last step is the ring.
- **A quotation or one idea:** The size of the lettering does the work: shout one half, print the other small.
- **A choice:** The ring sits between the answers, and each answer gets its honest consequence.

## If your subject has things to show
No picture here shows a bed, a book or a machine, and you don't need one: the hull carries the numbers, the words carry the subject. If a thing must be seen, draw it in SVG as shipyards paint a sign on a hull: flat, one color, 13 px strokes with square ends, no shading, about as large as the ring. A photograph goes square-cornered on white steel with nothing on top of it. With no 3D program, reuse these pictures by cropping, sliding and changing the paint; don't imitate a new one with gradients. If no quantity needs the hull, leave the picture out and use painted steel.

## What ruins it
Bright ripples behind words. The sea as wallpaper. A box laid over the picture to rescue the text. Anchors, ropes and wheels as ornament. "All aboard", "smooth sailing", "rough waters". A waterline set by eye. Rust everywhere: she is a working ship, not a wreck.
