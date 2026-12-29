# Cutline

Make the edge between two colours carry a fact: where the plan ends, when a van leaves, how many trips pay for a change.
Set the explanation against that edge at speaking size and the numbers at poster size, so the room sees the difference and the reader can check it.

Use this for reviews, operating accounts and decisions with a threshold. Take another style for a product reveal, a personal story or an uncertain forecast with no defensible reference point.

## Build the review from the accounts

Start with the monthly table on page 5 of [the example](deck.html). Reconcile it to the quarter, check the plan and the same period last year, then write the first sentence.
Give each cost one name, clear on first reading, and keep it through to the vote.

1. **How did we do?** Name the quarter and give two comparable differences from plan in one sentence. No need for a contrast.
2. **Against what?** Give actuals an unbroken ink column. Set plan, last year and both differences alongside. Right-align tabular figures. Keep percentage points off the cash axis.
3. **What moved profit?** Bridge from plan to actual. Lead with the movement that changed the outcome. Reconcile every step to the detailed table.
4. **What happened?** Beside the deciding comparison, write two short paragraphs: what changed, then what the customer got and what it cost. If the quarter went well, show what worked and whether it can recur.
5. **Do the numbers hold?** Show the monthly lines, totals and plan in one real table. Keep the ink column. Name the comparison in the headline and mark just those two cells.
6. **Where was it different?** Rank units against a common target at the colour boundary. Set each rate beside its count (“22 of 30”). Add counts before dividing: 45 of 60 here, 133 of 140 elsewhere. Report customers’ reasons separately.
7. **What changes next?** Put a date, an action and a named owner on each line. Include the check after the change. Dates on a rota don’t warrant a ruler.
8. **What do we decide?** Ask for the vote. Price the proposal, draw break-even against a named baseline and give the condition for continuing. Here, saving 120 of 1,100 trips pays for the trial; service still has to hold.

## Set the opening to scale

- Use equal depths and a common zero at plan. Beats grow right, misses left. With opposing signs, put zero at `1920 × |miss| / (|miss| + beat)` px from the left. Set each clause in the space its bar leaves.
- Two beats: “Revenue and profit both beat plan.” Put the sentence above the bars. From the left, +£240k runs 1,920 px and +£120k runs 960 px. Mark £30k every 240 px.
- Two misses: start both at the right. [The losing quarter](source/loss.html) measures −£2.76m and −£3.66m in 46 and 61 intervals of £60k. Move labels outside short bars. At zero, print “on plan” with no bar.
- Filling the page preserves the ratio **within** a quarter. A £24k miss can fill as much space as a £360k miss. Label every ruler (“£30k per notch”). If it changed, say so there (“£30k per notch; last quarter £60k”). If only spacing changed, add “Scale changed since last quarter”.
- For direct comparison across quarters, fix the zero and pixels per pound across both pages. Leave unused space. Never stretch a bar to fit type.

## Read the signs correctly

- On the results page, direction is actual minus plan. **Solid adds to profit; hollow cuts it.** A £600k cost overrun goes right, hollow. Keep the key and the printed signs. Draw outlines inside the measured extent.
- In the bridge, sign each step by its effect on profit: extra costs go down. Start each step where the previous one ended. Draw plan and actual as solid totals from zero, not as movements.
- Include zero and every running balance in one scale. If a step crosses zero, draw it straight through a labelled zero line. Keep the negative total below it. Mark the gap only if the ruler and its label fit.
- More than four movements? Add equal-width columns with short names. Group only related items and show their parts in the table. If still crowded, split at a verified subtotal and carry it forward at the same scale.

## Find the edge for another subject

- No clock? If customers bought less, separate order count, order size and price. If only order size fell, draw ten planned cases per order, cut at eight ordered and price the two missing cases. Don’t invent a motive.
- New page, late deliveries by week: draw the target across the page, set each week’s deviation above or below it and label the rates. Give the worst week the only accent. Use plain SVG rectangles and HTML labels; no picture needed.
- School: compare attendance by year against target, with pupil-days attended and possible. Hospital: measure the wait from discharge decision to transport against the agreed time.
- Club: show how many membership renewals cover a rise in pitch hire. Bank: bridge net interest income in money and show the margin change separately in basis points.

## Ink and lettering

- On a 1920 × 1080 stage, allow 72 px at the sides for words and run the data to the edge. Align the heading to the evidence. Keep the small page number in the lower right.
- Barlow SemiBold, 75–124 px, tight mixed case for statements. Barlow Regular, 36–45 px for reading. Barlow Condensed Medium for amounts and dates, up to 292 px. Keep labels at least 28 px.
- Use `--paper` (#DCE7FA) for the page, `--ink` (#171D2D) for type and amounts, `--rule` (#9DAAC0) for subordinate divisions. Reverse paper and ink on a dense plot.
- `--flare` (#FF5939) marks the exception or decision, **not** negative numbers. Put ink on it or it on ink. Give it the whole field only for the vote. Switch tick colour as the ground changes.
- For a company blue, use its darkest shade as ink and keep a warm exception. If blue must be the exception, change the page to a warm neutral and the ink to charcoal. Test both reversals. Use open, embeddable house type; check the widest loss before replacing the narrow figures.
- When the numbers change, [redraw the scales](source/README.md), rewrite the headlines and chart descriptions, and inspect the whole review. Preserve the comparison, not the silhouette.
