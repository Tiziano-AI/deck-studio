# dental-chart: "Nothing hurts yet."

**The idea.** Things nobody has looked after are teeth: the longer the neglect, the deeper the pocket beside the root, and the dentist's red pencil says what each one needs. It's funny because the dentistry is exact, and it can turn serious on the next slide because nothing in it is a cartoon.

**Wonderful for** anything that decays quietly and costs more later: buildings, equipment, old software, contracts, skills, supplier or policy reviews, a maintenance budget, a plan of repairs.
**Wrong for** patients, illness, injury or death; children's or old people's care; redundancies; any slide where a tooth would be a person, or where the neglect was somebody in the room's fault. Wrong for a real dental practice too (it would look like clinical advice), and for good news: a healthy mouth has nothing to say.

## Rules
- **Whole mouth once.** It opens the deck. After that move closer: one tooth, two that meet, a gap, a card. A mouth is never decoration: at the close the teeth hold the card.
- **Type.** Young Serif for headlines (90–152 px, one line, a plain sentence with a full stop) and for the names of things (46–84 px). Radio Canada Big for text (30–38 px, never under 28) and every **printed** price. Mynerve only for handwritten entries on the appointment card, including their prices. Use the font files here: this Young Serif has been changed so that 1 doesn't read as I.
- **Colour has a job.** Red `#d3101f`: work to do. Blue `#1f4fae`: done, or handwriting. Dark red `#8f0c26`: treatment words on gum, where bright red can't be read. Gum `#e4938a`, mouth `#360a13`, root `#f2dcae`, enamel `#fbfaf6`, card green `#bdd8cf` (once). Text is mouth-dark on gum, root and enamel; enamel or blush `#f3c3ba` on the mouth. No other colours.
- **Space.** 80 px at the sides. Teeth, gum and roots may run off the slide; words never do. The gum line does a job every time: it's the chart's curve, the table's sum line, the floor under a conclusion.
- **Evidence.** Depth is the number: 1 unit is 1 mm on a real tooth, from zero at the neck. To 3 pale, 4 and 5 darker, 6 and over darkest. In charts the gum starts at zero. Print the figure on the tooth as well.
- **Marks.** `root canal` (a line down each root): replace the inside, keep the shell. `crown` (a ring): new cover over something sound. `filling` (a dot): small repair. `pull` (two parallel lines): take it out. `gone` (an X): **already missing**, never "remove". Say in the notes what each means in your subject.
- **Tone.** The dentist is calm. No puns beyond the headline, no smiling teeth, blood, drills or pain faces. Let the gap be serious.

## Change the content
Everything is in `deck.html`. Lists sit at the top of `<script id="slides">`; titles, sentences, notes and the appointment card are in the HTML. Names, numbers and prices are always HTML words over the drawing. Change the `aria-label` texts (`put(...)`) too, and recompute every sum.
- **Mouth:** `HALL`, left to right, 16 above and 16 below: `[name, number, treatment]`. `LIMIT` is where trouble starts; it lands on the dotted line. Order is yours: put the worst at the back, where names fit. Upper places 1, 3, 14 and 16; lower 1 or 2, and 15 or 16; in shorter rows only the two ends. **Six names at most**, up to nine letters. A bad tooth without a treatment stays red and unnamed. Put the healthy names in the notes.
- **Fixed IDs, groups or more than six repairs:** keep the natural order, print IDs on the crowns, key the treatment marks inside the mouth and list IDs by repair tier on the bill. Without a measured depth, use `dashLine:false` in `Teeth.jaw` to omit the threshold without changing gum shades (`bad`).
- **One tooth cut open:** three stages from harmless to painful, a price for each. The layers stay enamel, dentine, nerve; the sentence beside them is yours.
- **Long in the tooth:** `SPENT`, eight values. Best when they fall. For fewer, cut the same number from the `years` list of teeth.
- **Two films:** `film(id, x, y, lost)`, `lost` from 0 to 1, over two paragraphs of 45–60 words. Films show a state, not a quantity.
- **Bite:** `BITE`, four above, five below. Each upper one stands on the two beneath it, so order both rows until that is true.
- **Gap:** one thing that has already gone, one sentence, its two neighbours.
- **Bill:** `PLAN`, four to seven rows; the first figure here is the tooth’s number in the opening mouth (upper row 18–11, 21–28; lower 48–41, 31–38). End the headline before x = 1620 (1540 px from the left margin) to clear the long root. Shorten it rather than wrap. The totals under the table are typed in the HTML.
- **Card:** one dated line per appointment. Circle only what you’re asking people to approve. Check the weekdays or omit them if the year is unknown.

## Other numbers of things (`source/counts.html` shows both)
- **Up to 16: one jaw.** `Teeth.jaw({things, up:true, k, y})`, where `k` is 1760 divided by the sum of the teeth's widths in mm (26.5 for 9 things). Names stand upright under their teeth at two alternating heights, 120 px apart where two bad ones are neighbours; the headline goes beneath. Up to 10, name all; above that, only the bad ones. Below 7, use the big teeth of the bite.
- **17 to 32: two jaws.** 12 above and 11 below works; the mouth just gets narrower. **Never invent things to fill a mouth.**
- **33 to 60: groups.** One tooth per group, three readings each: `years:[2,8,3]`, 20 teeth for 60. Print the readings at `at[].read`, name only the groups with a bad one. If groups aren't natural, show the worst nine and say "9 of 60".
- **Over 60:** the worst nine, or an itemised bill. Numbers far above 11 leave the root: set `LIMIT` so that they don't.

## A slide that isn't here
Ask what a dentist would do with it. **Ranking:** a straight jaw, deepest first. **Share of a whole:** ten front teeth, some with `gone` or an empty `gap:true`. **Before and after:** the same tooth twice, `done:true` for blue. **Timeline:** the card, or one tooth per month in a lower jaw. **Process:** leader lines on one cutaway tooth. **Quotation:** the open mouth without the card. **Long text:** a white page with one film. **Photo:** in a film's rounded frame, in grey. **Another table:** gum behind the rows, mouth behind the total.
If a thing has no picture here, **don't draw it**: a boiler is a tooth with "boiler" on it. Build from `Teeth.draw`, `jaw`, `mark` and `pen`; use no icons, stock teeth or 3D.

## The same slide for others
| | Teeth | Number, limit | Bill says |
|---|---|---|---|
| School | roof, boiler, lockers, labs | years since repaired, 6 | checks skipped, works now |
| Bank | payments, ledger, backup | years since upgraded, 4 | upgrades skipped, replacement now |
| Hospital | lifts, pumps, doors, scanners; never patients or staff | months overdue, 3 | services skipped, repairs now |

**What ruins it:** a second full mouth; small or sideways names; more than six named; red for emphasis; gradients or shadows on the gum; dental words used wrongly; figures that don't add up; explaining the joke.
