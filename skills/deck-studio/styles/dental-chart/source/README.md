# How this was made

There are no pictures. `deck.html` holds everything: the script `teeth` draws teeth, gum, pockets and pencil marks as SVG paths from a list, and `slides` holds the lists and places the words. No build step, image model or 3D.

- `counts.py` takes the drawing script out of `deck.html` and writes `counts.html`: 9 things and 60 things. `python3 counts.py`
- `lining.py` made `fonts/YoungSerif-Regular.ttf` from the original: the figures 0–9 now show the font's own lining figures, because its old-style 1 looks like an I. It needs `fonttools`; you only need it for a new version of the font.
- Fonts, all under the SIL Open Font License, licences in `fonts/`: Young Serif, Radio Canada Big, Mynerve.

## Real
- **Fees on slide 2:** what NHS dentists in Scotland are paid from 1 December 2026: review examination £11.20, one-surface filling £18.15, molar root canal £219.45, crown £213.35. Patients pay less. [Statement of Dental Remuneration, Amendment 170](https://www.scottishdental.nhs.scot/wp-content/uploads/2026/10/Amendment-No.-170-to-the-SDR-Pay-Award-12-October-2026.pdf). Amendment 171 of 10 December 2026 leaves them unchanged. Check before you reuse these.
- **Pocket depth:** up to 3 mm healthy, 4 to 5 mm code 3, 6 mm and more code 4. [SDCEP](https://periodontalcare.sdcep.org.uk/guidance/assessment/clinical-examination/periodontal-probing/), [BSP](https://www.bsperio.org.uk/assets/downloads/BSP_BPE_Guidelines_2019.pdf). Real charts take six readings a tooth; three here, along one side.
- **Marks:** red to do, blue done, X already missing, a line down each canal, an outline for a crown: [DALE Foundation](https://learning.dalefoundation.org/upload/courses/12/content/resources/color-indications-charting-symbols.pdf), [eCampusOntario](https://ecampusontario.pressbooks.pub/dentalwellness3/chapter/week-4-dental-charting/). Two parallel lines for an extraction: [Tennessee Department of Health](https://www.tn.gov/content/dam/tn/health/program-areas/oral-health/SOP%20Manual%20-%20Eighteenth%20Edition%20-%20June%207,%202019.pdf). Practices differ.
- **Tooth sizes:** *Wheeler's Dental Anatomy*, table 1-1. Tooth numbers: the two-digit FDI system.
- **Decay:** three to four years through enamel is an average with a wide spread, and early decay can stop. [NCBI](https://ncbi.nlm.nih.gov/books/NBK551699/), [Woodward 1993](https://hdl.handle.net/1807/144162). "Quiet until it reaches the nerve" is a fair short form, not a law.
- **The tooth that rises into a gap (slide 6):** 83% of unopposed back teeth did, in [Craddock and Youngson 2004](https://www.nature.com/articles/4811082).

These were read as search extracts and page excerpts, not from cover to cover.

## Invented
Damson Row Hall, its 32 things, years, bookings, people, dates and every price on slides 3 to 8. The repair prices were set near published UK guide prices: [gutters, boards and scaffold](https://www.checkatrade.com/blog/cost-guides/fascia-soffit-guttering-replacement-cost/), [ceiling](https://www.checkatrade.com/blog/cost-guides/house-repair-cost/), [flat roof](https://www.checkatrade.com/blog/cost-guides/roof-replacement-cost/), [drain lining](https://www.mybuilder.com/plumbing/price-guides/drain-relining-cost), [rewiring](https://www.elec-mate.com/guides/commercial-rewire-cost), [floor sanding](https://www.fantasticservices.com/cost-guides/flooring/floor-sanding/), [a hall boiler](https://mycommunity.org.uk/files/images/Managing-your-Community-Building-COF-presentation-Sept-25.pdf). No source was found for the wiring test, drain flush, roof check and floor polish. The two X-ray films are drawn, not taken from anybody.
