"""Transparent ink grain. Independent pixels at the join; flecks wrap."""
from random import Random
from PIL import Image

rnd = Random(1977)
n = 331
paper = Image.new("P", (n, n))
paper.putpalette([24, 11, 24] * 4 + [255, 254, 228] * 4)
paper.info["transparency"] = bytes([17, 10, 5, 1, 2, 8, 14, 35])
paper.putdata(rnd.choices(range(8), weights=[1, 3, 5, 6, 5, 3, 2, 1], k=n*n))
for _ in range(110):
    x, y = rnd.randrange(n), rnd.randrange(n)
    for k in range(rnd.randrange(2, 7)):
        paper.putpixel(((x+k) % n, (y+k//3) % n), rnd.choice((0, 7)))
paper.save("images/tooth.png", bits=4, optimize=True)
