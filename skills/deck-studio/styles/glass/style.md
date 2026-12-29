# Behind the glass

**The idea.** One ordinary object stands behind, under or in every version of a thing, and nothing else changes. People judge with their own eyes, then the numbers confirm it. The test is the style; glass is only its first subject.

**Wonderful for** choosing between materials, finishes, settings or suppliers; before and after; what is shown and what is hidden (privacy, access, disclosure); showing that a cheaper choice is good enough, or isn't. **Wrong for** a subject with nothing to compare or see through, for grief and danger (it is sunny), and for totals with no variants.

## Rules
1. **One object, the whole deck.** A blue cup and two clementines here. Pick something everybody can name, in two strong colours, with one fine detail (leaves). It comes back in the drawings, the diagram and the last picture.
2. **Change one thing.** Same object, distance, light, crop and size. Say the distance. If two things changed, it isn't a test.
3. **Picture first, number under it.** Never a number inside the picture. Look at each pair: a picture you can read beside "0 of 10" is a lie, and so is "one clementine" above two.
4. **Show the choice that loses, at its best.** Satin wins at a metre; show that before changing the distance.
5. **Colour has jobs.** Sage `#b9cfbf` is the wall, cream `#efe9dc` the shelf and the page you study, night `#001d20` the close. Orange `#f26a0a` is what to look at (as text: rust `#9c3500`). Cobalt `#1238c9` is everything else you count. Ink `#10201f`. Green belongs to leaves and glass.
6. **Type.** Proza Libre, two weights. ExtraBold 86–134 px for headlines, line height 1.04, or 1.14 where a g or y hangs over a tall letter. Medium 34–38 px for reading, 28 the least. Headlines are spoken sentences with a full stop. Figures aren't all one width, so right-align columns.
7. **Words go on wall, shelf or page**, never on the object or on reeds.

## Which slide to copy
| You have | Copy | Change |
|---|---|---|
| six versions, one line | sample line | names in HTML under the panes, on their centres |
| a count out of a whole, over time or places | blind | `BLINDS` and `WINDOWS`: one slat is one thing; over 40, let a slat be ten and say so |
| two sides, two voices, before and after | split view | the seam; the object crosses it, whole on one side, sliced on the other |
| the rule of the test | close-up | your best close-up, the sample covering half the object |
| how the choice behaves when conditions change | comparison | two finalists down, three conditions across |
| why | section | the object from above or in section, to scale, sight lines pale |
| the full specification | price list | a real table, a strip of the real thing beginning each row |
| the ask | night view | the winner in its place, in another light |

**A slide that isn't here.** A plain bar chart: a blind turned on its side, slats from the left, the pale frame as long as the whole. A timeline: one strip as wide as the slide, its sample changing at each date. A big quote: a split view without the second text. A chapter: one flat reeded shape, one line. A list: the table without numbers. Leave the picture out when it would only decorate.

## Your subject isn't in the folder
**Never pass the clementines off as your test.** Make yours by the first route that works:
1. **Photograph real samples** (fabric, paper, paint, lenses, screens). Phone on a stack of books, focus and exposure locked, window light, all shots within ten minutes. Leave the object where it is and swap only the sample; keep a hand's width of bare wall at the left. Fabric: over the same cup. Paper: the same stamp on each. Paint: the same cup before each card. Then `python3 source/try_it.py photos …` crops all alike and warns if the light moved.
2. **Let the computer run it** when the variable is digital. `try_it.py jpeg` really compresses one photograph and prints the sizes; `try_it.py filter` works out coloured filters (write "calculated" on the slide). Screen sizes, contrast and typefaces work the same way: one picture, one setting. `source/other-tests.jpg` shows both.
3. **Draw it.** `source/reed.py` slices any flat shape as real reeded glass would and returns plain SVG: `plain(shapes, x0, seam) + reeded(shapes, seam, x1, 66, 1.7) + shine(seam, x1, 66, 1080, "id")`. Shapes are lists of points: three flat colours and a darker side are enough. Let the object cover four reeds or more on the glass side, and keep `shine()`, or the slices look like torn paper. `satin(shapes, smear, "id")` blurs the drawing; no words in it. A drawing explains. It isn't evidence, so don't write "see for yourself" beside it.
4. **Blender:** `source/glass.py`; replace `subject()`, or add a glass to `PATTERN`.

**No variants at all?** Use the blind, split view, section, price list and reeded drawing for what is hidden or missing. That is still this style.

**Three rebuilds.** *School, new reading books:* one paragraph in four typefaces, photographed at a child's desk; a slat is a pupil who read it aloud without a stop; the split view pairs pupil and teacher. *Bank, how much a statement should show:* the same invented statement in four layouts; reeds over what the branch can't see; a slat is a complaint; the table ends in cost per customer. *Hospital, curtains for a ward:* one blue jug behind five fabrics, at one and three metres, by day and with the lamp on; a slat is a bed; the close is the ward at night. No patients in the pictures.

## What ruins it
A new object on every slide. Glass laid over everything as decoration. Numbers printed in a picture. A picture that contradicts its figure. Glossy stock fruit. A grid of equal cards. Thin type.

**To change this deck** edit the lists at the top of `source/build.py` and run it; or edit `deck.html` by hand, every word is HTML. More in `source/README.md`.
