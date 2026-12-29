"""The things in the case. Each function draws one object, alone, as a transparent picture.

    uv run --with numpy,scipy,pillow python objects.py            all of them
    uv run --with numpy,scipy,pillow python objects.py duck clock     some of them

`dens` is how strongly a material stops the beam: 0.5 cloth, 1 to 2 plastic or tin, 3 steel, 6 and up for wire.
"""
import sys, os
from xray import *
O = (0, 0), 0, 1                                   # placed in the middle, not turned
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'images')


def anvil(px=520, w=5, h=2.5, off=(.62, -.02)):
    s = Scan(w, h, px); p = off, 0, 1; x, y = s.local(*p); D = 2.7
    s.add(MET, D, s.poly([(-1.05, 1), (1.55, 1), (1.55, .72), (.95, .62), (.62, .42), (-.55, .42), (-.8, .5), (-1.05, .46)], p, 1.1, .04))
    for a, b, d in ((1.12, 1.32, .20), (.86, .96, .10)):      # the square hole and the round one, bored down from the top
        s.add(MET, -D, s.poly([(a, .97), (b, .97), (b, .47 + b / 6.6), (a, .47 + a / 6.6)], p, d))
    s.add(MET, D, s.poly([(-1, .865), (-1.38, .865), (-1.38, .4), (-1, .44)], p, 1.0, .03))
    side = [(-.62 + .27 * np.sin(np.pi * i / 90) - .33 * (i / 90)**3, .46 - .96 * i / 90) for i in range(91)]
    s.add(MET, D, s.poly(side + [(-a, b) for a, b in side[::-1]], p, .92 - .3 * np.sin(np.pi * np.clip((.46 - y) / .96, 0, 1))))
    s.add(MET, D, s.poly([(-1.12, -.48), (-.9, -.36), (.9, -.36), (1.12, -.48), (1.18, -.92), (.62, -.92), (.45, -.8), (-.45, -.8), (-.62, -.92), (-1.18, -.92)], p, 1.24, .05))
    t = np.clip((-1.36 - x) / 1.5, 0, 1); r = .225 * np.sqrt(np.maximum(0, 1 - t**2.2)) * (1 - .42 * t) + .018
    c = .855 - r + .1 * t**2
    s.add(MET, D, np.where((x < -1.36) & (x > -2.86), 3.8 * np.sqrt(np.maximum(r * r - (y - c)**2, 0)), 0))
    return s

def anvil_close():
    """so near that it fills a slide; 960px to the unit, 1920 by 1080"""
    return anvil(960, 2, 1.125, (.12, -.5))

def thermos(px=260):
    s = Scan(4.7, 1.5, px); p = (-2.22, 0), 0, 1; L, R = 4.1, .62
    skin = [(0, 1e-4)] + shoulder(0, R, .14) + smooth(L - 1.05, L - .4, R, R - .2) + smooth(L - .4, L - 1.06, R - .245, R - .045) + shoulder(.05, R - .045, .11)[::-1] + [(.05, 1e-4)]
    s.add(MET, 3.6, s.lathe(skin, p))
    core = [(.2, 1e-4)] + shoulder(.2, R - .13, .3) + smooth(L - 1.2, L - .5, R - .13, R - .27) + [(L - .37, R - .27), (L - .37, R - .305)] + smooth(L - .51, L - 1.21, R - .305, R - .17) + shoulder(.245, R - .17, .26)[::-1] + [(.245, 1e-4)]
    s.add(MET, 3.6, s.lathe(core, p))
    s.add(ORG, .8, s.lathe([(.27, 1e-4), (.27, R - .42), (.33, R - .26), (.46, R - .185), (L - 1.2, R - .185), (L - .95, R - .23), (L - .72, R - .31), (L - .72, 1e-4)], p))
    s.add(INO, 2.4, s.lathe([(L - .62, R - .06), (L - .62, R + .01), (L + .28, R - .08), (L + .36, R - .16), (L + .36, 1e-4), (L + .28, 1e-4), (L + .28, R - .18), (L + .22, R - .15)], p))
    plug = [(L - .55, 1e-4), (L - .55, R - .3)]
    for i in range(7): plug += [(L - .5 + i * .07, R - .30), (L - .465 + i * .07, R - .24)]
    s.add(INO, 2.0, s.lathe(plug + [(L + .05, R - .32), (L + .05, 1e-4)], p))
    s.add(INO, 3.0, s.lathe([(.55, R + .006), (.55, R + .05), (.72, R + .05), (.72, R + .006)], p))
    return s

def umbrella(px=230):
    s = Scan(6.7, 1.7, px); p = (-2.55, -.32), 0, 1; x, y = s.local(*p)
    s.add(MET, 9, s.tube([(-.35, 0), (5.2, 0)], .045, p))
    s.add(MET, 6, s.lathe([(-.62, 1e-4), (-.62, .01), (-.35, .06), (-.1, .08), (0, .08), (0, 1e-4)], p))
    for i in range(8):
        c = np.cos(2 * np.pi * i / 8 + .2)
        s.add(MET, 9, s.tube([(.05, .06 * c), (1.6, .2 * c), (3.75, .24 * c)], .021, p))
        s.add(MET, 9, s.tube([(1.75, .19 * c), (2.75, .06 * c)], .016, p))
        s.add(MET, 5, s.tube([(3.8, .24 * c), (3.8, .24 * c)], .05, p))
    s.add(MET, 4, s.lathe([(2.65, .05), (2.65, .1), (2.95, .1), (2.95, .05)], p))
    t = np.clip((x - .02) / 3.7, 0, 1); R = .07 + .31 * np.sin(np.minimum(1, t * 1.12) * np.pi * .62) * np.where(t < .93, 1, 1 - (t - .93) * 3)
    for k in range(5):                                  # furled cloth: five folds wound round the stick
        wob = R * (1 + .13 * np.sin(8 * k / 5 * 2 * np.pi + t * 7)) * (1 - .14 * k)
        s.add(ORG, .62, np.where((t > 0) & (t < 1), 2 * np.sqrt(np.maximum(wob**2 - (y - .03 * R * np.sin(t * 9 + k * 1.7))**2, 0)), 0))
    s.add(INO, 1.2, s.lathe([(3.1, .36), (3.1, .4), (3.22, .4), (3.22, .36)], p))
    s.add(ORG, 3.4, s.tube([(4.55, 0), (5.3, 0)] + [(5.3 + .46 * np.sin(np.pi * i / 24), .46 - .46 * np.cos(np.pi * i / 24)) for i in range(25)] + [(5.05, .92)], .115, p))
    s.add(MET, 5, s.lathe([(4.5, .12), (4.5, .14), (4.62, .14), (4.62, .12)], p))
    return s

def pan(px=210):
    s = Scan(5, 3, px); p = (-.8, 0), 0, 1; R = 1.32
    s.add(MET, 2.1, s.spin([(-.02, 1e-4), (-.02, R - .22), (.06, R - .14), (.46, R), (.5, R + .02), (.5, R - .05), (.12, R - .2), (.09, R - .26), (.085, 1e-4)], p))
    s.add(MET, 2.1, s.poly([(R - .05, -.17), (R + .5, -.12), (R + 1.2, -.17), (R + 1.2, .17), (R + .5, .12), (R - .05, .17)], p, .18, .02))
    s.add(MET, 2.1, s.spin([(.32, .11), (.32, .23), (.5, .23), (.5, .11)], ((-.8 + R + 1.4, 0), 0, 1)))
    s.add(MET, 2.1, s.poly([(-R, -.18), (-R - .22, -.1), (-R - .22, .1), (-R, .18)], p, .12))
    for a in (-.09, .09): s.add(MET, 5, s.spin([(0, 1e-4), (0, .045), (.2, .045), (.2, 1e-4)], ((-.8 + R - .16, a), 0, 1)))   # rivets
    return s

def books(px=270):
    s = Scan(2.5, 2.7, px)
    def book(w, h, t, at, rot, spiral):
        p = at, rot, 1; q = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        s.add(ORG, 1.5, s.poly([(a * .95 + .02, b * .945) for a, b in q], p, t - .08)); s.add(ORG, 2.4, s.poly(q, p, .08))
        if not spiral: s.add(ORG, 2.4, s.poly([(-w / 2, -h / 2), (-w / 2 + .05, -h / 2), (-w / 2 + .05, h / 2), (-w / 2, h / 2)], p, t))
        else:
            for i in range(26):
                b = -h / 2 + .12 + i * (h - .24) / 25; e = t / 2 + .036
                s.add(MET, 7, s.tube([(-w / 2 - e, b), (-w / 2 + e, b)], .018, p));
                for z in (-e, e): s.add(MET, 9, s.tube([(-w / 2 + z * .96, b)] * 2, .024, p))
    book(1.5, 2.15, .5, (0, 0), 4, False); book(1.25, 1.75, .26, (.12, -.12), -9, True)
    return s

def clock(px=290):
    s = Scan(2.7, 3.1, px); c = 0, -.2; p = c, 0, 1; R = .72
    s.add(MET, 3, s.spin([(-.28, R - .05), (-.28, R), (.28, R), (.28, R - .05)], p))
    s.add(MET, 1.6, s.spin([(0, 1e-4), (0, R - .04), (.03, R - .04), (.03, 1e-4)], p)); s.add(INO, .8, s.spin([(0, 1e-4), (0, R - .05), (.03, R - .05), (.03, 1e-4)], p))
    for r, n, a, b in ((.34, 22, -.16, -.12), (.22, 16, .24, -.05), (.16, 12, .02, .27), (.26, 20, .18, -.3)): s.add(MET, 4, s.poly(cog(r, n, a, b), p, .06))
    s.add(MET, 9, s.tube([(-.3 + (.05 + .0021 * i) * np.cos(i * .24), .24 + (.05 + .0021 * i) * np.sin(i * .24)) for i in range(120)], .012, p))
    s.add(MET, 9, s.poly([(-.03, -.05), (.03, -.05), (.02, .42), (0, .5), (-.02, .42)], p, .05)); s.add(MET, 9, s.poly([(-.025, -.05), (.025, -.05), (.018, .56), (0, .6), (-.018, .56)], (c, -118, 1), .05))
    for i in range(12): a = i * np.pi / 6; s.add(MET, 6, s.tube([(.565 * np.cos(a), .565 * np.sin(a)), (.635 * np.cos(a), .635 * np.sin(a))], .014, p))
    for g in (-1, 1):
        a = np.radians(90 - g * 38); q = (c[0] + 1.12 * np.cos(a), c[1] + 1.12 * np.sin(a)), np.degrees(a) + 180, 1
        s.add(MET, 3, s.lathe([(0, 1e-4), (0, .1), (.06, .26), (.2, .37), (.24, .37), (.24, .33), (.1, .22), (.04, .08), (.04, 1e-4)], q))
        s.add(MET, 8, s.tube([(R * np.cos(a), R * np.sin(a)), (1.16 * np.cos(a), 1.16 * np.sin(a))], .03, p))
        a = np.radians(270 + g * 32); s.add(MET, 6, s.tube([(R * np.cos(a), R * np.sin(a)), (1.02 * np.cos(a), 1.02 * np.sin(a))], .05, p)); s.add(MET, 5, s.tube([(1.02 * np.cos(a), 1.02 * np.sin(a))] * 2, .075, p))
    s.add(MET, 9, s.tube([(0, R), (0, 1.02)], .025, p)); s.add(MET, 6, s.box(.24, .09, .09, ((c[0], c[1] + 1.04), 0, 1), .02))
    s.add(MET, 8, s.tube([(-.42, 1.12)] + arc(0, 1.3, .42, 180, 0) + [(.42, 1.12)], .03, p))
    return s

def robot(px=260):
    s = Scan(2, 3.3, px); D = 1.9; f = 0, .02
    def at(x, y): return (f[0] + x, f[1] + y), 0, 1
    def tin(w, h, d, x, y, r=.05): s.add(MET, D, s.box(w, h, d, at(x, y), r, .045))
    tin(.98, 1.05, .7, 0, 0); tin(.72, .58, .6, 0, .92); s.add(MET, 4, s.tube([(0, .5), (0, .66)], .1, at(0, 0)))
    for x in (-.16, .16): s.add(MET, 7, s.spin([(0, .05), (0, .12), (.22, .12), (.22, .05)], at(x, .98)))
    for i in range(5): s.add(MET, 8, s.box(.025, .13, .05, at(-.14 + i * .07, .74), .01))
    for x in (-.45, .45): s.add(MET, 5, s.tube([(x * .8, 1.02), (x * 1.06, 1.02)], .07, at(0, 0)))
    s.add(MET, 9, s.tube([(0, 1.2), (0, 1.5)], .02, at(0, 0))); s.add(INO, 4, s.tube([(0, 1.53)] * 2, .07, at(0, 0)))
    for g in (-1, 1):
        tin(.24, .82, .3, g * .68, .02, .03); s.add(MET, 6, s.tube([(g * .45, .32), (g * .75, .32)], .05, at(0, 0))); s.add(MET, 4, s.spin([(0, .09), (0, .17), (.2, .17), (.2, .09)], at(g * .68, -.5)))
        tin(.34, .72, .42, g * .25, -.9, .03); tin(.42, .24, .68, g * .27, -1.32)
    for y in (-.32, -.06): s.add(MET, 6, s.lathe([(-.36, 1e-4), (-.36, .105), (.3, .105), (.3, .045), (.35, .045), (.35, 1e-4)], at(0, y)))
    for r, n, x, y in ((.2, 14, -.2, .3), (.14, 10, .1, .33), (.1, 9, .3, .22)): s.add(MET, 5, s.poly(cog(r, n, x, y), at(0, 0), .08))
    return s

def duck(px=420):
    s = Scan(3.7, 3, px); p = (-.02, -.38), 0, 1
    parts = [((0, 0), (1.0, .64, .70), 0), ((-.52, .12), (.60, .56, .5), 0), ((.93, .34), (.42, .2, .26), 38), ((-.52, .92), (.55, .53, .52), 0)]
    def body(x, y, z):                                  # soft lumps run together
        e = 0
        for (cx, cy), (a, b, c), r in parts:
            u, v = (x - cx) * np.cos(np.radians(r)) + (y - cy) * np.sin(np.radians(r)), -(x - cx) * np.sin(np.radians(r)) + (y - cy) * np.cos(np.radians(r))
            e = e + np.exp(8 * (1 - np.sqrt((u / a)**2 + (v / b)**2 + (z / c)**2)))
        return np.log(e) / 8
    egg = lambda cx, cy, a, b, c, r=0: lambda x, y, z: 1 - np.sqrt((((x - cx) * np.cos(r) + (y - cy) * np.sin(r)) / a)**2 + ((-(x - cx) * np.sin(r) + (y - cy) * np.cos(r)) / b)**2 + (z / c)**2)
    s.add(ORG, 3.4, s.blob(body, p, .95, wall=.085))
    s.add(ORG, 3.4, s.blob(egg(-1.14, .90, .30, .085, .2, -.22), p, .22, wall=.25)); s.add(ORG, 3.4, s.blob(egg(-1.10, .75, .24, .07, .18, .12), p, .2, wall=.25))   # bill, open
    s.add(ORG, 1.3, s.blob(egg(.26, .06, .52, .27, .09, .12), p, .1)); s.add(ORG, 1.3, s.blob(egg(.40, .12, .34, .15, .07, .3), p, .1))   # wing
    s.add(INO, 7, s.tube([(-.72, 1.10)] * 2, .075, p)); s.add(MET, 5, s.tube([(-.73, 1.11)] * 2, .03, p))    # eye
    s.add(MET, 3.4, s.box(.40, .12, .3, ((.08, -.90), 0, 1), .03, .03)); s.add(MET, 5, s.box(.09, .13, .09, ((.08, -.80), 0, 1), .02))   # squeaker
    return s

def case(px=170):
    L, H, D = 8.3, 5.35, 2.7; s = Scan(9.9, 6.6, px); f = .1, -.12
    def at(x=0, y=0, r=0): return (f[0] + x, f[1] + y), r, 1
    s.add(ORG, .95, s.box(L, H, D, at(), .55, .07))
    for i in range(9): s.add(ORG, 1.4, s.box(L - 1.3, .09, .05, at(0, -2 + i * .5), .02))
    rim = lambda k: arc(L / 2 * k - .55, H / 2 * k - .55, .55, 0, 90, 14) + arc(-L / 2 * k + .55, H / 2 * k - .55, .55, 90, 180, 14) + arc(-L / 2 * k + .55, -H / 2 * k + .55, .55, 180, 270, 14) + arc(L / 2 * k - .55, -H / 2 * k + .55, .55, 270, 360, 14)
    path = np.array(rim(1.005) + rim(1.005)[:1]); seg = np.hypot(*np.diff(path, axis=0).T); run = np.r_[0, np.cumsum(seg)]
    n = int(run[-1] / .086)
    for k in range(n):                                  # the zip, tooth by tooth
        d = run[-1] * k / n; j = min(np.searchsorted(run, d, 'right') - 1, len(seg) - 1); u = (d - run[j]) / seg[j]
        q = path[j] + u * (path[j + 1] - path[j]); t = (path[j + 1] - path[j]) / seg[j]; m = np.array([-t[1], t[0]]) * .055
        s.add(MET, 9, s.poly([tuple(q - m - t * .0225), tuple(q + m - t * .0225), tuple(q + m + t * .0225), tuple(q - m + t * .0225)], at(), .12))
    s.add(MET, 3, s.tube(rim(.982), .035, at(), closed=True))
    for y in (-.62, .62):                               # telescopic handle, folded
        for r0, r1, a, b in ((.105, .085, -3.95, 3.0), (.075, .055, -3.9, 3.6)): s.add(MET, 2.6, s.lathe([(a, r1), (a, r0), (b, r0), (b, r1)], at(0, y)))
    s.add(INO, 2.2, s.box(.32, 1.75, .3, at(4.32, 0), .1)); s.add(MET, 5, s.tube([(4.32, -.7), (4.32, .7)], .05, at()))
    for y in (-2.05, 2.05):
        s.add(INO, 3.2, s.spin([(-.16, .12), (-.16, .36), (-.1, .42), (.1, .42), (.16, .36), (.16, .12)], at(-4.5, y))); s.add(MET, 8, s.spin([(-.12, .05), (-.12, .13), (.12, .13), (.12, .05)], at(-4.5, y)))
        s.add(MET, 6, s.spin([(0, 1e-4), (0, .05), (2.5, .05), (2.5, 1e-4)], at(-4.5, y))); s.add(ORG, .8, s.box(.5, .75, 2.1, at(-4.1, y), .1))
    s.add(INO, 1.6, s.tube([(-.95, 2.72), (-.9, 2.9)] + arc(-.72, 2.86, .19, 170, 95, 8) + arc(.72, 2.86, .19, 85, 10, 8) + [(.95, 2.72)], .13, at()))
    for x in (-.95, .95): s.add(MET, 5, s.tube([(x, 2.62), (x, 2.82)], .1, at()))
    return s

ALL = dict(anvil=anvil, anvil_close=anvil_close, thermos=thermos, umbrella=umbrella, pan=pan, books=books, clock=clock, robot=robot, duck=duck, case=case)
if __name__ == '__main__':
    for name in sys.argv[1:] or ALL:
        f = f'{OUT}/{name.replace("_", "-")}.webp'; print(name, ALL[name]().cutout(f, trim=name != 'anvil_close'), os.path.getsize(f) // 1024, 'KB')
