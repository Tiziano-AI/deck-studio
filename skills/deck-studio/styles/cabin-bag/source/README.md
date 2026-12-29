# How the pictures were made

No 3D program and no image model: `xray.py` is a small X-ray machine in Python. It adds up how much
material the beam meets at each pixel and lets the rest of the light through. `objects.py` uses it to draw
each thing in the case.

    uv run --with numpy,scipy,pillow python objects.py          # every picture, a minute or two
    uv run --with numpy,scipy,pillow python objects.py duck     # one

Each picture goes to `../images/<name>.webp`, transparent, exact on white, darker where two overlap.

## A new object

Write a function that makes a `Scan(width, height, px)`, adds parts and returns it, then add it to `ALL`.
A part is a material (`ORG` orange, `INO` green, `MET` blue), a density and a shape seen from above:

| Shape | For |
|---|---|
| `lathe(outline, p)` | anything round, lying down: bottle, pen, tin, bone, candle |
| `spin(outline, p)` | anything round, seen from above: plate, wheel, coin, clock |
| `box(w, h, d, p, r, wall)` | cartons, phones, radios; `wall` makes it hollow |
| `poly(points, p, depth)` | flat things cut to an outline: blade, gear, key, book |
| `tube(points, r, p, bore)` | wire, pipe, strap, handle |
| `blob(field, p, depth, wall)` | soft moulded things: toy, shoe, fruit |

`p` is `(x, y), turn, scale`. This is a whole object:

    def pill_bottle(px=260):
        s = Scan(2.4, 1.2, px); p = (-1, 0), 0, 1
        s.add(INO, 1.2, s.lathe([(0, 0), (0, .45), (1.5, .45), (1.5, .4), (.06, .4), (.06, 0)], p))
        s.add(INO, 2.4, s.lathe([(1.4, .47), (1.4, .53), (1.9, .53), (1.9, 0), (1.84, 0), (1.84, .47)], p))
        for i in range(7): s.add(ORG, 3, s.box(.3, .16, .16, ((-.7 + i * .17, -.2 + (i % 3) * .19), i * 41, 1), .08))
        return s

Hollow things need an outline that goes out along the skin and back inside it. Good densities: cloth 0.5,
plastic 1 to 2.5, tin 2, steel 3, wire 6 to 9.
