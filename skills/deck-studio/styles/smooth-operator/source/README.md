# How the deck is made

Everything is flat: HTML text and SVG paths. The only picture files are the official wordmark. Words, sizes, colors and the two modes stand in [deck.html](../deck.html); change them there.

Only people, leaning pages, charts and whatever else falls on the floor have to be calculated. `kit.py` draws them with Python's standard library: people with `person`, `rank`, `crowd` and `stand_here` (footprints); pages with `page`, `inside`, `held`, `picture` and `way` (time); figures with `chart`; anything else you can outline with `cutout`. Each says what it wants. Print a drawing in `source/`, then put it in place of the slide's `<svg class="floor">`:

```bash
python3 -B - <<'DRAW'
from kit import *
y = 762; fall, body, box = held('holds', 470, y, 138, 122, 1012, 44, True)
print(svg('From above, somebody stands on a line and holds up a page.', fall, wall(104, 930, y), body, stand_here(1180, y - 44, 3.6)))
print(box)    # the style of the <blockquote> in that page
DRAW
```

That is slide 2. The others, and three the deck doesn't have:

```python
# 1  people on a floor, one of them answers
svg('…', crowd(rank(478, 158, ('case', 1012), ('answers', 976, 1), ('child', 1030), ('phone', 984), ('bike', 1022), gap=38)
             + rank(1056, 158, ('trolley', 508), ('chair', 474), ('hips', 502), gap=22), 158), bleed=True)
# 3  two pages side by side: both rest on the same height
foot = hands('holds', 978, 106)
a, abody, abox = held('holds', 236, 978, 106, 104, 860, 176, side=36, foot=foot)
b, bbody, bbox = held('lifts', 1088, 978, 106, 956, 1712, 176, side=36, foot=foot)
# 4  a chart: labels are the paragraphs that belong to it
floor, labels, unit, step = chart([('Central', 61), ('Airport', 48), ('Harbour', -19)], 796, 726, cyan='Central', x1=1730)
# 5  the band behind one row of a table, and the line under it
slab(104, 1790, 390, 104, 'band') + wall(104, 1790, 390)
# 6  one page whose length is time: held for 3, 3, 0 and 3 of 17 days
floor, ends = way([(3, 1), (3, 1), (8, 0), (3, 1)], 104, 76, hands('holds', 880, 138), 262, stop=True)
# a limit that two bars cross; a screenshot in a page; a drip stand that isn't in the kit
chart([('Quay', .64), ('Wick Lane', .96), ('Beacon', 1.08)], tall=520, target=('under', .9), says='Stay under 0.90')
x1, shot = picture('images/rooms.jpg', '…', 'rooms.xlsx, week 12', 104, 900, 176, 16/9); page(104, x1, 900, 176)
cutout('M-24 0H24V-5H1.5V-150H9V-153H11V-160C5 -160 4 -163 4 -168V-186C4 -190 8 -191 12 -191H22C26 -191 30 -190 30 -186V-168C30 -163 29 -160 23 -160H13V-153H9V-150H1.5V-196H16V-191H18V-199H-1.5V-5H-24Z', 1180, 900, 220, door=(-80, 100, 700))
```

- `more.jpg` shows slides the deck doesn't have: long titles, four more charts, a screenshot, a share, a new object, and everybody in the kit by name.
- `cast.json` holds 20 figures: shadow and outline from above, in centimetres, feet at 0,0.
- `people.py OUT.json name ...` computes a new pose in depth; `sun.py` is its geometry: 12 degrees, shadows one and a half times as long as the thing is tall. Needs numpy (Blender's own Python has it) and is never needed for a deck.
