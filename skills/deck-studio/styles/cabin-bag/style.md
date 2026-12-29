# Cabin bag

An airport scanner shows what is really in the case, and a red box goes round the one thing that has to come out.
Everything is see-through: color says what a thing is made of, darkness says how much of it there is.

**Wonderful for** deciding what to leave out: plans, budgets, roadmaps, scope, backlogs, contracts, a crowded term or diary.
It is funny without blaming whoever packed.
**Wrong for** cutting people's jobs, for news with nothing to take out, and for borders or policing, where a scanner isn't a joke.

## Rules
- **Orange** is what people asked for or use, paper, and the case itself. **Blue** is weight: work, cost, time. **Green** is equipment (handles, wheels, belt),
  or a third kind of thing. The darkest blue is kept for the anvil: whatever is too heavy.
- **Red** does two jobs only: one box on a slide, tight round what must come out, and the line of the limit. Words about either may be red.
- The ground is white. Depth comes from laying one see-through thing on another, never from a shadow. The levels are `--o1` to `--m5` in the deck.
- B612 was drawn for cockpit screens. Bold, tight (-.04em), in plain sentences for titles; Regular for reading. No small capitals, no labels above titles.
  Only the tags carry capitals, because real ones do.
- Titles say the finding, and one joke is enough. Pick objects people can guess from: an umbrella for rain refunds, a pan for the café.
- Words sit on quiet ground: the case lining, the pan, the anvil's face (white there, ink everywhere else). Never on the zip, gears or springs.
  If the object has no quiet spot, put the number beside it.
- An object in the case says *what*. How *much* is on the belt, the table or the chart, to scale. Write the number on the object too.

## Changing the numbers
| Slide | What to change |
|---|---|
| Belt | `--w` on each parcel, `--wk` for pixels to the unit. The limit is at 123 + limit × `--wk`. Alternate wide and narrow parcels; a narrow one's name goes on the lower row with a leader. |
| Table | `--n` in each bar. The outline of the orange bar is the whole: 5px × 46, plus its border. |
| Cases | `--n` the total, `--j` the blue part. Pixels to the unit = 640 ÷ the largest; write it in both `calc()`s. The red line is at 900 − limit × that. |
| Lock | A cut is 70px a unit, down from y=570. A finished pin rests in its cut with its joint on the seam (y=500); an unfinished one stands on the blank key. |
| Tags | `--w` on each bar. Three letters for where or when it lands. |

## Objects
In `images/`: case, anvil, thermos, umbrella, pan, books, clock, robot, duck, each transparent. Turn them, resize them, overlap them; use no blend mode.
`anvil-close.webp` fills a slide and carries a title. In the deck as SVG: lock, key, paper clip, envelope, tag, small case, belt.
- **With Python:** `source/README.md` shows how to make a new object in about ten lines. No 3D program.
- **Without:** draw it in SVG from the side or from above, never at an angle, and always with something inside it, because an outline alone isn't an X-ray.
  Flat plate: one fill at .3 to .4. Hollow: a pale fill and a dark 5 to 9px edge. Solid and round: `url(#pin)`, clear at the edges and dark in the middle.
  Wire: the same path four times, thick and faint to thin and strong. Holes and gaps: leave them white. Borrow from the lock and the envelope.
- **Neither:** a parcel with a word in it is enough. Leave the picture out before you use one that doesn't mean anything.

## Slides that aren't here
- **A list or agenda:** parcels on the belt, or table rows without the bars. **A quote:** the letter, with one thing in the envelope beside it.
- **A trend over time:** ink line on white, orange fill under it at `--o2`, red line for the limit. **Shares of a whole:** one long parcel, divided.
- **A process:** the belt, left to right, one parcel a step. **Two overlapping loads:** two see-through bars on one row; the dark part is the clash.
- **A section break:** one object, very large, bleeding off the slide (`data-bleed`), with one sentence.

**A school** with too full a term: books for reading, clock for the timetable, umbrella for the wet-weather plan; the anvil is the new marking scheme. Belt in lessons.
**A bank** with too many projects: draw a coin (disc and rim), a card (plate, chip, coil of wire) and a padlock (reuse the pins and key). Tags carry the quarter: Q1, Q3.
**A hospital** cutting forms: pill bottle (`source/README.md`), clipboard, thermometer. Objects only: no bodies or bones, or it looks like somebody's scan.

## What ruins it
A glowing blue on black. Fake scanner screens, codes and crosshairs. Two red boxes. Solid flat icons among the see-through ones.
The packed case more than once. An object nobody can connect to its name. Bars whose length was guessed.
