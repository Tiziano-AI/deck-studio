# Standstill

**The idea.** A photograph is cut, and the line of colour at the cut runs on, one band for everything you count. The picture becomes its own bar: ordinary phone photographs, upright and sideways, dim and bright, look chosen, and each says a number.

**Wonderful for** a story told with somebody's own photographs and one count for each: a renovation, a season, a journey, field work, a ward, a shop. **Wrong for** a subject without photographs, for values nobody can count in bands (percentages, negatives, ratios) and for pictures of people in distress: turning them into stripes is unkind.

## Make a run
```html
<figure class="down" data-run="47" data-band="12" data-cut=".8" style="left:216px;top:332px;width:201px">
  <img src="images/ward.jpg" width="720" height="540" alt="…"><b class="key">one night</b>
  <figcaption><b class="num">47</b><span class="name">Ward 3</span></figcaption></figure>
```
Keep the common CSS and the script at the end of `deck.html`. Change `data-run` and the bands, their hairs and the `<figcaption>` follow: below a `down` run, 24 px beyond an `across` run. **Change the printed number yourself.**
- `down` hangs from `top` and takes a width. `across` starts at `left` and takes a height. The photograph always stands before that line, so the bars share a start. To the left of an `across` run it needs height × image width ÷ image height × cut: start the run at least that far in, or the picture leaves the slide.
- `data-photo="images/ward.jpg"` with no `<img>` gives the run alone, for tables, charts and beside text. Show the photograph itself on an earlier slide.
- `<div class="strip">` lays `across` figures end to end; there `data-work="12"` makes the photograph itself 12 bands wide.
- **One slide, one scale:** the same `data-band` for every run. Longest value × band must fit: 12 px down or 7 to 27 px across for up to about 50. Keep the unit for comparison even beyond 60 if the bands still read. If not, let a band be more (a week, €1,000) and say so in the key. 4.5 draws half a band.

## Photographs
Run `python3 source/photos.py images 760 photo.jpg` to turn the picture upright and drop its location. Use 760 px on the long side for rows and strips, 1300 for any photograph that fills a slide. Use the dimensions it prints on the `<img>`. Apart from the toning below, never retouch, frame or round them, and never crop them to one shape: the uneven heights are the look.
- **Where to cut.** Cut *across* things that hang, stand or lie in rows: cables, planks, shelves, a striped towel. Four or more colours along the line is good. The edge (`1`) is only the default. `source/cuts.html?../images/a.jpg` shows ten cuts of a photograph each way; copy the best number. Keep one cut down and one across per photograph through the deck, so its cloth stays its name.
- **Dull edge:** move the cut inwards (`.9` to `.5`), towards light or an object; the picture simply ends there. Our hallway is black at its edge and full of white cable at `.6`.
- **Nearly black everywhere:** cut first, then `data-tone="brightness(3)"`; it develops picture and run alike. A black run with white hairs still counts, so honest darkness can stay.
- **Pale, or white:** white hairs vanish. Use `data-line="#111"`, or `data-tone="brightness(.55) contrast(4)"`.
- **One photograph:** let it fill the slide, then cut it at other heights for the other slides. One picture holds six or eight different cloths.
- **Four:** four rows 270 px high, or columns 430 px wide. **Eight:** hanging columns 201 px wide. **Twelve:** the same with columns of 144 px and names under 12 letters. More: choose twelve and say how many you left out.
- **None for one item:** leave that place white and set its number. Never borrow another picture.

## Rules
- **Say what one band is, on the picture:** `<b class="key">one day</b>` in the first figure, or a `.over` bracket over a stretch. The key needs 120 px free to the left of a `down` run, or 60 above an `across` run. If a caption has to explain the bands, the slide isn't finished.
- **Colour comes only from the photographs.** Everything else is ink `#111` on white, or white on `#120c09` for a night page (hairs in the page's colour: `data-line="#120c09"`). No accent, tint or panel. Colour identifies; length alone measures.
- **Type:** Sofia Sans Condensed. Black for titles, numbers and the word to act on, Medium for the rest. Titles 92 to 150 px, 245 on the opener, one line if possible; numbers 84; text 32 to 40; nothing under 28.
- **Space:** 96 px at the sides, 60 at top and bottom for every word. Only photographs and runs may touch the edge.
- **Words on a run** only where its line is dark and even for the height of the letters. Otherwise beside it, on white.
- **Truth:** a ranking that leaves rows out says so in its title ("The six longest: 114 of 121 days"). Totals appear and add up. A plan is called a plan.

## Slides that aren't here
- **Before and after:** two runs from one start line, same photograph or same place, the difference as white space with an arrow.
- **Plain chart without photographs:** `down` runs from one line, value below, name above. On a calendar, use short ink dashes for the other state.
- **Text to read:** one line of text to one band, so lines = number. Break the lines yourself and count them.
- **How it works:** move a run from one place to another at the same scale; dot the outline it left.
- **Nothing to count:** the photograph alone, uncut. Once in a deck, for the moment the waiting ends.
- **A school:** eight classrooms, a band a day without heating. **A bank:** branch doors, a band a customer in the queue; amounts at €1,000 a band. **A hospital:** corridor, bed, garden, a band a night; never patients.

## What ruins it
Bands of different size on one slide. Stock pictures. A run with no number, for decoration. Shadows or boxes to rescue words from a busy run. Smooth blends instead of one hard line. Eight slides of hanging columns: turn it, lay it end to end, take the photographs away.
