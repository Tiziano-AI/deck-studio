# Redrawing Cutline

Open [the eight slides](../deck.html) with the adjacent fonts and runtime intact. The drawing code lives in the page, just after the slides. There are no illustration files or build steps.
[The losing quarter](loss.html) is an alternative opening, results page and profit bridge, not pages 9–11. Like the deck, it needs the package's `runtime/` folder copied into this style's folder. Both quarters are fictional.

## What redraws from the text

- **2 · Results.** `drawResults()` reads actual and plan from the first three money rows. Direction is actual minus plan. Put `data-cost` on a cost row to reverse the profit test, not the direction. The third row gets the accent. Update the printed differences, rates and commentary separately. Keep the header height on `thead tr` so the plot lines up in WebKit.
- **3 · Profit.** Each `.waterfall > div` holds one name and a `.display` amount in thousands. Enter plan, signed effects on profit, then actual. Check the sum: `drawBridge()` draws the final total independently. Add movements before actual; columns share the width. Put `.exception` on the one to single out.
- **3 · Ruler.** With four movements, the main bridge divides the shortfall into twelve intervals if it has room and the first three balances stay at or above plan. Update the gap and its scale label by hand. Otherwise the script drops the annotation. In the losing case the ruler instead follows the first drop: £2,760k in 23 intervals of £120k, through zero. Change that loop and label together.
- **6 · Places.** Add or remove whole `.site` elements for four to eight units. `drawSites()` reads `.plan .display` as a percentage and `.count` as “22 of 30” (integers without commas, denominator positive). It rounds the labels, not the bar lengths. Order by rate, lowest first. Place `.exception` on the group being discussed. Check that the counts add up, names fit in two lines and the note clears the bars. Write the group totals and the customer responses separately.

## What to set by hand

Recalculate the SVG spans and the notches before fitting the words. In each tick group, `data-ticks` counts intervals, not interior marks. `data-start` and `data-step` are in pixels.

- **1 · Opening.** Plan at x = 1,152; 3.2 px per £1,000, so £30k is 96 px. In the losing case, both start at x = 1,920 and step left by 1,920 / 61 px. See the [style guide](../style.md) for a change of sign or scale.
- **4 · Departure.** From 05:30 at y = 350, move down 22 px per minute. At 05:50 the towels are ready; at 06:00 the vans used to leave.
- **8 · Vote.** The full width is June’s 1,100 trips. Set the cut at 1,920 × 980 / 1,100 px and the notches 100 trips apart. Move `data-cut` with that edge so ticks on the orange side switch to ink.

Update headings, keys, page numbers, highlighted cells and chart descriptions along with the figures. Check the words over the shortest bars and the page number against its new ground.

Barlow Regular, Barlow SemiBold and Barlow Condensed Medium are unmodified TTFs from the Google Fonts repository, directories `ofl/barlow` and `ofl/barlowcondensed`. Both families carry the same [SIL Open Font License 1.1](../fonts/OFL.txt).
