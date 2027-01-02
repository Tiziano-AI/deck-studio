# Snow pit

Somebody digs into the winter and reads it, layer by layer. The snow stands against the sun: hard layers are dark blue, and **the weak layer everything rests on is where the light comes in.**

**Wonderful for** showing that the cause isn't the trigger: reviews after a failure, technical debt, foundations, gaps in learning, neglected upkeep, anything laid down over time where one thin part carries the rest.
**Wrong for** launches, team pages, offers, plans without a past, and causes that don't lie on top of each other.
**Never for** accidents, injury, illness or death; real avalanches, rescue or advice on where it is safe to go; people as the thing that falls (job cuts, "an avalanche of orders"); a named person as the trigger. People die in avalanches. The style shows a method, not a danger, and nobody in it falls.

## The rules
1. **One weak layer, one light.** The weak layer is the brightest thing on the slide and needs no circle, arrow or red. Nothing else glows. If your data has no weak layer, take another style.
2. **Two places.** Inside the pit the snow is deep blue and the words are white (`wall`, `slope`, a shaded `field`). In the open it is pale and the words are night blue `#071a3d` (`stack`, `stakes`, `profile`, `field`). Alternate them. A `field` with `shadow` bridges the two; `evening.jpg` closes in the open.
3. **Weight is hardness.** Commissioner Block for headlines and big numbers; Commissioner Thin only for the weak thing: `<i class="thin">March</i>`. One thin word per headline. Text in Commissioner Text. The files hold Latin letters for all of Europe; for Greek or Cyrillic see `source/fonts.py`.
4. **Orange `#ff5a26` and red `#e23a1c` come from outside:** a hand, a tool, a mark on a stake. Never for "bad". Don't use the green, yellow, orange, red and black of avalanche warnings as a scale.
5. **Sizes:** headline 84 to 132 px, two lines (three on the last slide), one number up to 250, text 34 to 38, words on a drawing 30, a table 28 and its sentences 33. Margins 84 left, 60 right.
6. **Everything to scale.** Depth is an amount, width or hardness is a share. Say on the slide what a height means.
7. **Quiet ground under words.** In a `wall`, put them in a layer at least 100 px high with hardness 0.8 or more. On a `field`, use `calm` 0.6.

## Making it with your own numbers
Take `snow.js`, `fonts/`, `images/` and `runtime/` along and copy the slide nearest to yours. Drawings are `<svg data-bleed viewBox="0 0 1920 1080" role="img" aria-label="…" data-snow='{…}'>`; `snow.js` draws them from the numbers, the same way each time. Several in one list are drawn in order. Words are HTML placed over them with the same sums. Rewrite each `aria-label`. A mistake is named in the browser's console.

| `draw` | `layers`, top to bottom | Where things land |
|---|---|---|
| `wall` | `[height in px, hardness 0–1]`, weak: `[height, null]` | starts at `top`, heights add up; the last runs off the slide. `sky` and `glow` set how far light reaches in px |
| `stack` | `[depth, share %]`, the smallest share is the weak one | block top = `top` + `k` × sum of depths above it; foot = `top` + `k` × total depth. Set `ground` 19 px above the foot. Width = share × `full` / 100. Only the weak block centres on `cx`; the others shift up to 21 px either way. Leave at least 25 px extra beside the widest block |
| `profile` | the same | bars end at `axis`; lines fan out to table rows at `row0` + n × `rowH`; give the `tr` that height |
| `dents` | `[0]` fist to `[4]` knife | holes at `x`, first one at `y0` = `row0` + `rowH` / 2 |
| `stakes` | `[value]` | stake n at `x0` + n × (`x1` − `x0`) / (count − 1); snow at `base` − value × `k`; number right-aligned, ending 26 px left of the stake, 60 px type, box top 66 px above the snow |
| `column` | as in `stack` | `cx`, `w`, `top`, `base`; `taps` of 30 filled, `"went":true` if it broke |
| `slope` | none | surface through `x`,`y` at `angle` degrees. Measure `slab` + `weak` px perpendicular to it to find the bed. Along the slope, `crack` locates the break, `slip` sets its width, `dial` places the angle on the bed (0 hides it). Rotate the slab’s words by `angle` |
| `field` | outline points | `calm` whitens, `shade` adds the `dark` tint (try `shade` 0.87 for white words) |
| `shadow` | none | shades the right of a line from (`x0`, −10) to (`x1`, 1090). The edge undulates by about 26 px and fades from 59 px left to 26 px right of that edge. Keep words clear on both sides |
| `tracks` | path points | `size` and `step` set print size and spacing |

`seed` changes the crumbs, never the numbers. Set `k` so that everything ends by y 940. Two weak layers in the data: give the second one its own slide.

**Real snow words must be right:** fist, four fingers, one finger, pencil, knife go from soft to hard; a tap test is ten taps each from wrist, elbow and shoulder; slabs start most often between 30° and 45°. If your scale is a comparison, print it ("for us: a fist under 20%"). Sources: `source/sources.md`.

## Slides that aren't in the deck
- **List or agenda:** a `wall` with one layer per item, 130 to 170 px, hardness 0.8 and 0.96 in turn; each line in the middle of its layer, 44 px. The weak item is the light itself: name it in the headline, in Thin.
- **Timeline:** `tracks` across a `field` with `calm` 0.6; distance to scale, the words ending 60 px above the path. The weak moment is a Thin date, 84 px.
- **Quote or chapter:** the `wall`, one sentence, nothing else. **One number:** 250 px, Thin if weak, Block if strong.
- **Three options:** three `column`s, `w` 240, words underneath. **A share of a whole:** one `column` with its layers.
- **Plain text, names, a chart that isn't about layers:** a calm `field` and good type. Don't dress it in snow.

## When your objects aren't here
- The **bird** (`chough.png`, 210 to 310 px wide, feet about 0.64 × width below the top, so set `top` to snow height minus that distance) is only ever the trigger: small, light, innocent. The **shovel** (`evening.jpg`) is only the ask. No trigger in your story: no bird, and the drawings hold without it.
- **Another trigger:** draw a silhouette in SVG, up to 120 px high, of something people know from its outline (a key, a cup, a pen), feet on the snow. Draw the shape in `#fff6df` moved 3 px up and 3 left for the sun on its edge, then again in `#0b1424` on top, one detail in orange. If it needs explaining, write the word there instead.
- **Another ask:** a calm `field`, the headline at 132 px, the date in bold. A tool you can't draw well is worse than none.
- No new pictures of snow. The four tiles are enough for any format and any numbers.

**A school:** depth = lessons, share = pupils who passed the check. "Year 9 fails at percentages. It began with *fractions*." The exam question is the bird. **A bank:** depth = changes a year, share = changes with a second check; one entry in the holiday calendar is the trigger; stakes show how many products stand on the *2019* interface. **A hospital:** the appointment desk, never the patients. Depth = weeks, share = shifts filled; the long queue on Monday is the trigger, two weeks in *May* the weak layer.

**What ruins it:** a glow around something else; white boxes on the snow; the bird on every slide or as decoration; Thin for elegance; blue icons; a stack for data that don't rest on each other; drawings stretched until they stop being to scale.
