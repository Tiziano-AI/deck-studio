# Star chart

Every slide is a printed chart: things sit where they belong, are as large as they matter, and are named the way a map names places. Nothing on the page is decoration, because every dot, line, tint and bar is something counted or measured.

**Wonderful for** research, long time spans, discovery stories, rare events, maps and networks, any argument that rests on observation and has a gap in it.
**Wrong for** warm portraits of people, product launches that need photography, comic decks, or a story with no quantities at all: with nothing to plot, this is a plain serif on pale grey.

## Rules
**Type is a magnitude scale.** Each step is 1.585 times the last, the same ratio in diameter as one magnitude of starlight: 28, 44, 70, 111, 176, 280 px (`m6` to `m1`). Use no size between. Two or three steps a slide; the jump, not weight, makes the hierarchy. There is no bold. 28 is only for what an instrument prints: ticks, coordinates, table heads, labels nobody is asked to read aloud. Whatever unlocks the picture is 44 or larger, asides in italic too; cut words until it fits.
**Two voices.** Old Standard says what people say: titles, sentences, names, dates in prose. Its italic names single things and adds asides. Routed Gothic says only what an instrument says: coordinates, ticks, values, units, addresses. Its 1 is a bare stroke, so never set a name or a sentence in it. Units are raised small letters: 4ʰ, 100ᵈ, 6ᵐ.
**A name covers its territory.** Spaced capitals mean "this extends from here to here". Set letter-spacing so the word spans exactly the period, region or gap: (width − natural width) ÷ (letters − 1). See TWENTY MONTHS and NOBODY YET. Never space capitals for style.
**The frame is the axis.** Black and white bars at the edge are a real scale, one bar per unit (20 days, 10 arc-minutes, one month). Put the chart on the whole slide and read it from its border. No unit, no bars.
**Color has jobs.** Ink `#10151F`: observed. Five blues `#DCEAF0` to `#6AACCC`: how much, always in flat steps, never a gradient. Red `#E5401F` (text `#C9300F`): the one thing to look at. Yellow `#F9CB13`: not yet known, not yet done, still open; keep it for the hole in the argument. Paper `#F3F6F4` is cool; never warm it. Night `#131A4F` is for looking up or into a mechanism: two slides in eight, not next to each other. On night, lines are white to `#6480C3` and red lifts to `#FF5A36`.
**Space.** Left margin 96. Large type sits in the part of the chart where nothing happens (inside the pole, inside the trough, below the horizon). If there is no such place, turn or crop the chart until there is.

## Drawing evidence
- Dots: area is proportional to the quantity, radius = r₀ × √(value ÷ smallest). Smallest radius about 2 px, with a 3 px paper halo so neighbors separate. For precise comparison use position on the frame; area only shows rank.
- Density: count, smooth, then fill contours at 4 to 5 levels. The first level must leave most of the page bare.
- Two states of one thing: print both in blue `#2A8AD0` and red `#EF4C3A` with `mix-blend-mode: multiply`, shifted 15 px right and 8 px down. What changed is the only mark in one ink. Shift the grid too. This is the one place red means "after".
- Many events: one line each, inside a shape whose width is time. Give every line its own 2 px column on whole pixels, so busy runs close into bars and the gaps stay clean. Say what caused the gaps.
- No ruling finer than 2 px or closer than about 10 px: it shimmers on a projector. Rule half as many lines and give each the ink of two.
- Mechanism: stack plan, elevation and result on one shared horizontal scale and drop lines through all three.
- One mark that matters: crop in, then raise the limit you draw to (the cover stops at magnitude 6.0) until it is the largest and only colored mark in its region. Its name is 70. Leave out dots by a stated limit, never by eye.
- Write a value one way everywhere: 8.0 on the chart, in the example and in the table.
- Labels: test eight positions around the mark and take the one that hides no data. Move the name, never the dot.
- Tables: one rule under the head, no others. Extra space every few rows or at each new year; print a repeated year once. A small drawn state per row beats a status word.

## Slides that are not here
- **Section opener:** the cover's curved border, cropped differently each time, title (176) inside the arc and one new region of the same chart outside it.
- **Quote or bare statement:** 111 px on paper, off center, with the single dot, line or gap it talks about at true scale. The rest stays empty.
- **Timeline:** graduate the top edge in years and spread each period's name over its years. Events are dots sized by consequence.
- **Bars or ranking:** thin graduated bars from a common edge, value in Routed Gothic at the end, the subject in red.
- **Process:** stations on a curve with distances to scale; if steps take different times, their spacing does too.
- **How to do something:** work one case at full size in a yellow band that runs out from behind the chart: the marks enlarged in true proportion, one question, the answer to write down. The table under it keeps only the rows people must act on, at 44.
- **Agenda or list:** 44 px lines with a dot before each, its area the minutes or money it takes, figure at right.
- **People or partners:** place them by where they are or when they joined. Do not make cards.
- **Photograph:** one blue ink on paper, cropped to a circle with the double rim, or bleeding behind one graduated edge.
- **Big number:** 280 px, beside the marks it counts, all of them drawn.

## What ruins it
- Stars as wallpaper. If the subject is not the sky, there are no stars, constellations or telescopes: the dots are the client's own data. Keep the method and drop the astronomy.
- Glow, gradients, glass, texture, aged paper, engraved mythological figures, gold.
- Graduated borders on every slide. Half the deck is the limit, and vary it: a curve, one edge, a short scale, a full frame.
- More than one red thing on a slide, or yellow used as a highlighter.
- Evenly scattered or invented dots. Real data clumps, thins out and has holes.

## Craft notes
The sample's sky is real: Yale Bright Star Catalogue and Tycho-2 positions, contours counted from 284,000 stars. To crop closer, scale the chart about the pole and leave the graduated borders at their own size. Ternholm 117, its observatory and its people are invented.
Fonts: Old Standard TT and Routed Gothic, both SIL OFL 1.1; licenses are in `fonts/`. The published Old Standard TT has no Greek; its star letters were added from Old Standard 2.7.
