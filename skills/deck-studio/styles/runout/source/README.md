# Cutting *Sea Legs*

The band and its record maker have to approve a running order and a credit. All acts, titles, people, timings and the booking limit are fictional. Each side has 18 minutes; shifting the four-minute encore takes 22:00 / 14:00 to 18:00 / 18:00.

## Edit and rebuild

Words, sizes, drawings and times all stand in [deck.html](../deck.html). It works offline once the package's `runtime/` folder is beside it. No drawing runs in the browser.

- The example moves the last of five matinee tracks to the end of three evening tracks, and the encore fits exactly. When changing the premise, update the claim, the groupings and every drawn time together. Never edit the JPEG to change a time.
- **Scales.** Spine: 3.1 px a second from x = 728. Grooves on slide 5: radius = 846 − 24 × elapsed minutes around 365, 540; on slide 8 the same × 1.34 around 1390, 540. Strip on slide 5: 540 px for the 18 minutes. Refit them, the leaders and the label clearance to a new range.
- The ferry, printer's mark, cutting head and gatefold are original inline drawings. Change their descriptions with their subjects.
- To remake the blank surfaces only, run `node source/materials.mjs` from the deck's root, then `python3 -B source/paper.py`. These seeded generators use Python 3 with Pillow for encoding. The first draws light grazing the grooves, with no track gaps in it; the second wraps the paper flecks across tile edges.
- The three TTFs are unmodified. Keep each SIL Open Font License in [fonts/](../fonts/) with its face: Shrikhand, Space Grotesk and Caveat.
