# Tulip beds

A Dutch bulb field seen from straight above: every strip of colour is as long or as deep as the thing it stands for, and the words stand where the flowers have been cut. The higher you fly the flatter the colour gets, so one field can be a picture, a chart or a table.

**Wonderful for** anything divided, grown, kept or given up: budgets, land, seasons, programmes, a choice of what to stop so the rest gets stronger. It is cheerful and exact at once, and reads from the back of a hall.
**Wrong for** bereavement, deaths, redundancies. Never let a cut flower stand for a person: "cut the heads off" beside a staffing figure sounds like layoffs. Count hours, visits or euros instead.

## Rules
- **View.** Straight down, always, as if from a kite. One slide per deck may stand in the ditch and look sideways, to show what goes on underground. Never a slanted aerial view.
- **Light** comes from the upper left. Everything that stands up throws its shadow to the lower right, at about 38° below horizontal; tall things throw long ones.
- **Quantity is length or depth, never the number of flowers you happen to see.** Fix a scale (34 px = 1 hectare, 42 px = 1 tonne), start every bed on the same line and write the number beside it. Carry the scale over to the next slide, so the table turns into the field.
- **Words need quiet ground.** Text goes on soil, sand, water, a white petal or a flat colour. Only a title over 150 px may stand on cut green. Never on open flowers, never on a box laid over them: clear the bed instead.
- **Colour is state first, name second.** In bloom = running, on show. Cut green = stopped above ground, still working below, or not begun. Copper bulbs on sand = what you harvest. Hollows in the sand = what you never got. Bare soil = nothing there. Flower colours only tell neighbours apart; the same thing keeps its colour through the deck.
- **Ink.** `#24150e` on yellow, orange, pink, white, sand and petal; white on red, magenta, night, `--cut` green, soil and water. All colours are at the top of `deck.html`.
- **Type** is Sansita: ExtraBold for titles, names and totals, Regular for the rest. Titles 72 to 200 px, a full sentence with its full stop, no small heading above it. Text 32 to 34 px, table headings 28 px, nothing smaller. No capitals for emphasis, no italics.
- **Space.** Beds run off the edge of the slide; words keep 56 to 96 px from it. Two or three big areas per slide, soil gaps of 12 px or more between beds. Labels always in one order, number then name.
- **Rhythm.** Let the ground change from slide to slide: field, sand, petal, water, flat colour. Two slides on the same ground in a row only when the second transforms the first.

## Planting a bed: `bed.js`
Keep `bed.js` beside `deck.html` and load it in the head. Set the canvas’s left, top, width and height; the script positions it absolutely and allows it to bleed. It fills the box with whole flowers; change the number and the bed changes. `data-size` is one flower in px, from 14 (far off) to 70 (close).
```html
<canvas data-crop="red" data-size="20" style="left:566px;top:159px;width:566px;height:102px"></canvas>
```
Crops: `red orange yellow pink magenta white night`, `cut`, `bulbs`, `prints` (hollows), `grass`, `petals`. Keep `images/<crop>.webp` for each crop except `prints` (drawn by the script). Add `images/leaves.webp` for `cut` and for flowers without `data-bare`.

`data-tint="#5aa9e0"` turns white flowers or petals any colour. `data-bare` gives loose heads without leaves. `data-count="26"` plants exactly 26. `data-shape="M0 560L0 120 …Z"` fills an SVG path. `data-seed` rearranges. Keep one size within a comparison. When driving a browser yourself, wait for `html[data-planted="1"]`. With the export commands, check every bed in the proofs: the words can appear without the flowers.

## Slides that aren't here
- **Share of a whole:** one bed per item, all the same length; bloom up to the value, `cut` for the rest.
- **Big blocks:** flat colour fields side by side on `--soil`, width to scale, number and name in the top left corner. Shrink all numbers until they fit the narrowest.
- **One quantity over time:** a bed with `data-shape`; compute the path from the data. Dates on the soil below.
- **Several lines:** sand, up to four 8 px SVG lines like string between pegs, a peg at each value, thin lines for 0 and the maximum. Name each at its right end in dark ink; keep names 40 px apart.
- **Counting:** `data-bare data-count` at size 60 to 70 on sand, one flower per unit, up to about 40. Beyond that use length.
- **Steps or a plan:** one bed across the slide, width = time. Done is in bloom, the rest is cut green. Names and dates on the soil beneath.
- **Plain statement or section:** the canal, one sentence at 138 px, a few loose heads drifting. **Long text or a quotation:** the petal, two columns of 34 px at most 560 px wide.
- **More than twelve rows:** flat bands of equal depth, at least 48 px, over two slides. Say that depth no longer means anything.

## A subject without tulips
Keep the field as the chart and the ground; bring in at most one thing from the subject, seen from above. You need no 3D program or image model.
- **Reuse** the people (`.who`, six of them: straw hat, balloon, bicycle…), basket, barge, grass, bricks, water. The barge carries anything away; the brick road is any route. Don't enlarge people beyond 1.5 times.
- **Draw the rest in SVG as its plan view**, 200 to 500 px: a desk is a rectangle with an open book on it, a hospital bed is a white rectangle with a pillow, a coin is a disc. Two or three flat tones, lighter along the top and left edges, and the same outline first in `#1b110d` at 55%, moved right and down by the object's height (offset x : y = 5 : 4). No outlines, no gradients, no emoji.
- **Leave the picture out** when the thing can't be recognised from above (a contract, a law, software) or when the slide has a table: use flat bands, sand or the petal. The petal takes the subject's colours: `python3 source/flames.py images/flames.svg 5 '#0b3a5e' '#1f6fa8' '#8fc0e2'`.
- **A school:** counted heads on sand for minutes read, a desk from above with the child in the hat; the striped table as the timetable. **A bank:** side-by-side fields for two budgets, big blocks for branches, bulbs for what is saved; barge and band stay at home. **A hospital:** one bed per ward, bloom = seen on time, green = still waiting; blue and white by tint, no red, and say in words what green means.

## What ruins it
- Flowers as wallpaper: a bed that measures nothing, on a slide that isn't about the field. · Text on blooms, or a dark box to rescue it.
- Clip-art tulips, windmills, clogs, wood signs, script lettering. · Shadows that fall different ways, or soft drop shadows on text or cards.
- Every slide full of flowers. Three of these eight have none.
- A bed cropped by the slide edge while its length is the number; then only its depth may count.
