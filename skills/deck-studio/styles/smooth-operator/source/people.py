"""The cast. Usage: people.py cast.json [name ...]   (needs numpy; about 4 seconds a figure)

A figure is a list of parts, lowest first; from above each part is drawn over the one before it.
Local x = sideways, y = ahead, z = up. yaw 0 looks up the slide, -90 walks right, 90 walks left.
"""
import json, os, sys
from sun import *

ARM = {  # elbow, hand; sideways values are for the right arm and mirrored for the left
    'down': ((.25, 0, 1.12), (.25, .06, .86)),        'pocket': ((.35, -.06, 1.13), (.17, .07, .93)),
    'hip': ((.46, -.05, 1.17), (.17, .04, 1.02)),     'up': ((.24, .0, 1.70), (.20, .02, 2.0)),
    'lift': ((.33, .04, 1.66), (.40, .05, 1.93)),     'phone': ((.38, .10, 1.20), (.13, .05, 1.57)),
    'ahead': ((.24, .16, 1.10), (.2, .42, 1.06)),
    'swing': ((.24, .15, 1.14), (.21, .36, .98)),     'back': ((.25, -.17, 1.13), (.22, -.31, .90)),
    'pull': ((.25, -.17, 1.13), (.2, -.36, .84)),     'side': ((.36, 0, 1.18), (.46, 0, .97)),
    'halt': ((.21, .30, 1.47), (.17, .53, 1.80)),
    'under': ((.24, .14, 1.12), (.18, .33, .98)),     'knee': ((.20, .22, 1.62), (.12, .17, 1.52)),
}
def person(arms=('down', 'down'), yaw=0, tall=1.72, hair='short', coat=.86, flare=.02, step=0, wide=.105, at=(0, 0), bow=0):
    """coat = how far down it reaches; step = half a stride; bow = how far the upper body leans ahead."""
    lean = lambda p: (p[0], p[1] + bow * max(0, p[2] - .95), p[2] - .25 * bow * max(0, p[2] - .95)); b = []
    for s, a in zip((-1, 1), arms):
        y = s * step
        b += [cone((s*wide, y - .02, .05), (s*(wide+.025), y + .15, .04), .05, .042), cone((s*wide, y, .08), (s*wide, y*.55 + .03*(step > 0), .48), .052, .068),
              cone((s*wide, y*.55 + .03*(step > 0), .48), (s*.085, 0, .90), .07, .094)]
        e, h = ((s*q[0], *q[1:]) for q in ARM[a]); e, h = lean(e), lean(h)
        b += [cone(lean((s*.175, 0, 1.39)), e, .073, .058), cone(e, h, .056, .042), ball(h, (.046, .052, .062))]
    b += [cone((-.06, 0, .97), (.06, 0, .97), .122), cone(lean((-.105, 0, 1.3)), lean((.105, 0, 1.3)), .118), cone(lean((-.065, 0, 1.12)), lean((.065, 0, 1.12)), .112),
          cone((-.055, 0, 1.0), (-.06-flare, 0, coat+.1), .12, .118+flare), cone((.055, 0, 1.0), (.06+flare, 0, coat+.1), .12, .118+flare)]
    n, c = lean((0, .01, 1.44)), lean((0, .03, 1.605)); X, Y, Z = c
    h = [cone(n, c, .058, .055), ball(c, (.078, .098, .118)), ball((X, Y - .012, Z + .035), (.09, .104, .096))]
    if hair == 'bun': h += [ball((X, Y - .05, Z + .15), (.058, .058, .052))]
    if hair == 'long': h += [ball((X, Y - .045, Z - .02), (.115, .085, .135)), ball((X, Y - .06, Z - .12), (.12, .06, .09))]
    if hair == 'pony': h += [cone((X, Y - .1, Z + .07), (X, Y - .22, Z - .1), .038, .02)]
    if hair == 'curls': h += [ball((X, Y - .01, Z + .05), (.145, .145, .125))]
    head = soft(h, .025)
    if hair == 'hat': head = join(head, disc((X, Y - .01, Z + .05), .17, .011), disc((X, Y - .01, Z + .11), .1, .07, .03))
    if hair == 'cap': head = join(head, box((X, Y + .11, Z + .05), (.065, .06, .009), .008))
    go = lambda f: put(f, yaw, (*at, 0), tall / 1.72); return [go(soft(b, .045)), go(head)]
def hand(who, link): return [soft([who[0], link], .04), who[1]]
def things(yaw, *parts): return [put(f, yaw) for f in parts]

def cycle():
    w = [wheel((0, y, .345), .33, .017) for y in (-.52, .54)]
    t = [((0, -.52, .345), (0, -.05, .30)), ((0, -.05, .30), (0, .42, .86)), ((0, -.05, .30), (0, -.2, .9)), ((0, -.17, .82), (0, .42, .84)), ((0, -.52, .345), (0, -.17, .82)), ((0, .54, .345), (0, .42, .98))]
    bike = join(*w, *[cone(a, b, .019) for a, b in t], cone((-.24, .40, 1.0), (.24, .40, 1.0), .018), box((0, -.2, .93), (.07, .13, .025), .02))
    legs = [cone((s*.1, -.17, 1.0), (s*.12, .2, k), .095, .068) for s, k in ((-1, .82), (1, .66))] + [cone((-.12, .2, .82), (-.11, .05, .46), .066, .048), cone((.12, .2, .66), (.11, -.02, .24), .066, .048), cone((-.11, .03, .43), (-.11, .19, .42), .045, .04), cone((.11, -.05, .2), (.11, .12, .17), .045, .04)]
    top = [cone((-.09, -.17, 1.02), (.09, -.17, 1.02), .115), cone((-.1, .02, 1.43), (.1, .02, 1.43), .115), cone((0, -.12, 1.15), (0, 0, 1.35), .125)] + [cone((s*.17, .05, 1.48), (s*.27, .2, 1.24), .068, .054) for s in (-1, 1)] + [cone((s*.27, .2, 1.24), (s*.2, .4, 1.04), .053, .042) for s in (-1, 1)]
    head = soft([cone((0, .07, 1.53), (0, .12, 1.66), .056), ball((0, .13, 1.7), (.08, .1, .118)), ball((0, .11, 1.75), (.1, .135, .085))], .02)
    return things(-90, bike, soft(legs + top, .045), head)
def chair():
    w = [wheel((s*.29, -.08, .30), .285, .016) for s in (-1, 1)] + [cone((s*.29, -.08, .3), (s*.29, -.08 + .27*c, .3 + .27*z), .007) for s in (-1, 1) for c, z in ((1, 0), (-1, 0), (0, 1), (0, -1), (.7, .7), (-.7, -.7), (.7, -.7), (-.7, .7))]
    fr = [cone((s*.22, -.26, .45), (s*.22, -.32, .98), .018) for s in (-1, 1)] + [cone((s*.22, -.32, .98), (s*.22, -.44, .97), .022) for s in (-1, 1)] + [wheel((s*.2, .36, .08), .062, .018) for s in (-1, 1)] + [cone((s*.2, .22, .45), (s*.2, .42, .12), .017) for s in (-1, 1)] + [box((0, -.03, .45), (.22, .24, .025), .02), box((0, .5, .1), (.17, .1, .014), .012)]
    b = [cone((-.08, -.12, .60), (.08, -.12, .60), .12), cone((-.1, -.14, 1.0), (.1, -.14, 1.0), .118), cone((0, -.13, .7), (0, -.14, .95), .13)]
    for s in (-1, 1): b += [cone((s*.09, -.08, .58), (s*.1, .34, .6), .09, .068), cone((s*.1, .34, .6), (s*.1, .43, .2), .064, .046), cone((s*.1, .42, .16), (s*.11, .57, .15), .045, .04), cone((s*.175, -.12, 1.1), (s*.28, -.2, .86), .07, .055), cone((s*.28, -.2, .86), (s*.29, .04, .68), .053, .042)]
    head = soft([cone((0, -.13, 1.16), (0, -.11, 1.3), .056), ball((0, -.1, 1.33), (.08, .1, .118)), ball((0, -.13, 1.36), (.1, .105, .1)), cone((0, -.2, 1.4), (0, -.3, 1.22), .038, .02)], .02)
    plan = [join(*[box((s*.29, -.08, .3), (.03, .285, .28), .02) for s in (-1, 1)], box((0, -.1, .5), (.27, .2, .05), .02), soft(b, .045)), head]
    return things(90, join(*w, *fr), soft(b, .045), head), things(90, *plan)
def pram():
    w = [wheel((s*.2, y, .17), .155, .018) for s in (-1, 1) for y in (.55, 1.08)]
    tub = lambda p: np.maximum(ball((0, .82, .78), (.22, .46, .34))(p), p[:, 2] - .78)
    hood = lambda p: np.maximum(ball((0, .70, .76), (.23, .35, .42))(p), np.maximum(.76 - p[:, 2], (p[:, 1] - .74) * .8 - (p[:, 2] - .76) * .35))
    return join(*w, *[cone((s*.19, .46, .78), (s*.19, .34, 1.04), .016) for s in (-1, 1)], cone((-.19, .34, 1.04), (.19, .34, 1.04), .018), *[cone((s*.19, a, .19), (s*.19, c, .55), .015) for s in (-1, 1) for a, c in ((.55, 1.0), (1.08, .62))]), tub, hood
def dog():
    q = [cone((0, -.25, .42), (0, .2, .45), .1, .115), cone((0, .24, .5), (0, .35, .66), .068, .06), cone((0, .37, .70), (0, .55, .65), .066, .034), cone((0, -.32, .48), (0, -.48, .7), .03, .014)]
    q += [cone((s*.035, .33, .73), (s*.045, .30, .87), .03, .012) for s in (-1, 1)] + [cone((s*.06, y, .4), (s*.06, y + d, .03), .048, .025) for y, d in ((.2, .02), (-.27, -.04)) for s in (-1, 1)]
    return soft(q, .035)

CAST = {
    'answers':   person(('down', 'up'), 6, 1.76),
    'holds':     person(('lift', 'lift'), 0, 1.74),
    'phone':     person(('pocket', 'phone'), -18, 1.78),
    'hips':      person(('hip', 'hip'), 0, 1.66, 'bun', .55, .055),
    'waits':     person(('pocket', 'pocket'), 12, 1.82),
    'case':      person(('back', 'under'), -90, 1.8, 'hat', .56, .035, .24) + things(-90, box((.23, .36, .72), (.045, .23, .16), .02)),
    'trolley':   person(('swing', 'pull'), 90, 1.68, 'pony', .84, .02, .24) + things(90, join(box((.2, -.78, .40), (.12, .1, .28), .03, -.5), cone((.2, -.4, .82), (.2, -.66, .60), .014), wheel((.2, -.72, .06), .04, .02))),
    'shoulders': person(('knee', 'knee'), 0, 1.84) + things(0, soft([cone((-.07, 0, 1.76), (.07, 0, 1.76), .1), cone((-.05, 0, 2.02), (.05, 0, 2.02), .082), *[cone((s*.09, .02, 1.74), (s*.15, .17, 1.7), .062, .052) for s in (-1, 1)], *[cone((s*.15, .17, 1.7), (s*.14, .18, 1.44), .05, .04) for s in (-1, 1)], *[cone((s*.12, 0, 2.06), (s*.3, .02, 2.12), .05, .04) for s in (-1, 1)], *[cone((s*.3, .02, 2.12), (s*.42, .02, 2.3), .038, .032) for s in (-1, 1)]], .035), soft([ball((0, .01, 2.26), (.085, .095, .105)), ball((0, -.01, 2.3), (.095, .1, .08))], .02)),
    'child':     hand(person(('side', 'pocket'), 0, 1.7, 'long', .5, .06), cone((-.46, 0, .98), (-.45, 0, .62), .05, .045)) + person(('down', 'side'), 0, 1.12, 'curls', .7, .05, at=(-.72, 0)),
    'umbrella':  person(('swing', 'under'), -90, 1.72, 'long', .56, .05, .2) + [join(dome((-.06, .37, 1.70), .60, .34, (-.35, .5, .64)), cone((.33, -.18, .95), (-.21, .59, 1.98), .013))],
    'stick':     person(('back', 'ahead'), -90, 1.66, 'hat', .62, .03, .1, bow=.34) + things(-90, cone((.19, .6, .92), (.19, .66, .02), .018, .013)),
    'boxes':     person(('ahead', 'ahead'), 90, 1.78, 'short', .86, .02, .2) + things(90, box((0, .46, 1.13), (.24, .2, .15), .008), box((0, .44, 1.40), (.2, .17, .105), .008), box((0, .47, 1.595), (.16, .13, .075), .008)),
    'pram':      person(('ahead', 'ahead'), -90, 1.7, 'bun', .6, .045, .18) + things(-90, *pram()),
    'dog':       person(('down', 'swing'), -62, 1.74, 'cap', .84, .02, .12) + [cone((.42, .06, .96), (1.53, .12, .62), .013), put(dog(), -90, (1.25, .12, 0))],
    'lifts':     person(('lift', 'lift'), -10, 1.8, 'curls', .84, .02, 0, .17),
    'signs':     person(('hip', 'lift'), 4, 1.76, 'bun', .52, .06),
    'rings':     person(('lift', 'phone'), -6, 1.82, 'short', .84),
    'stops':     person(('down', 'halt'), 90, 1.76, 'short', .84, .02, .1),
    'bike':      cycle(), 'chair': chair(),
}
FINE = ('bike', 'chair', 'pram', 'dog', 'trolley', 'umbrella')                 # thin tubes need shorter steps
WIDE = {'bike': (-1.15, 1.6), 'chair': (-1.1, 1.4), 'pram': (-.8, 1.75), 'dog': (-.8, 2.2), 'child': (-1.2, 1.2), 'trolley': (-.8, 1.6), 'umbrella': (-1.2, 1.5), 'stops': (-1.0, 1.2)}
if __name__ == '__main__':
    out, names = sys.argv[1], sys.argv[2:] or list(CAST); book = json.load(open(out)) if os.path.exists(out) else {}
    for n in names:
        parts = CAST[n]; parts, plan = parts if isinstance(parts, tuple) else (parts, parts); x0, x1 = WIDE.get(n, (-.9, 1.35)); top = 2.45
        shade, box4 = outline(join(*parts), (x0, x1, -.9, K * top + .1), top, True, **(dict(step=.006, dz=.006) if n in FINE else {}))
        book[n] = {'height': round(-box4[1] / K / 100, 2), 'box': box4, 'shadow': shade, 'above': [outline(p, (x0, x1, -.95, .95), top, False, step=.006)[0] for p in plan]}
        json.dump(book, open(out, 'w'), indent=0); print(n, book[n]['height'], box4, len(shade), sum(map(len, book[n]['above'])), flush=True)
