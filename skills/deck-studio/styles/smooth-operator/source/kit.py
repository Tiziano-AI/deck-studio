"""The drawing kit. Standard library only. Every function returns SVG or HTML as text.

data-theme="light" on <html>: a low sun, and what stands there casts a shadow.
data-theme="dark": a door stands open at the same angle, and light falls through it onto the floor.
"""
import json, math, re
from pathlib import Path
HERE = Path(__file__).parent; C = json.load(open(HERE / 'cast.json')); TAN = math.tan(math.radians(12))
f1 = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
who_is = lambda answers: 'answers' if answers else 'other'

def slab(x0, x1, y, up, cls):
    """Whatever falls on the floor: starts between x0 and x1 on the line y, reaches `up` pixels, leans 12 degrees."""
    return f'<path class="{cls}" d="M{f1(x0)} {f1(y)}H{f1(x1)}L{f1(x1 + up*TAN)} {f1(y - up)}H{f1(x0 + up*TAN)}Z"/>'
def svg(label, *inner, bleed=False):
    return f'<svg class="floor"{" data-bleed" if bleed else ""} viewBox="0 0 1920 1080" role="img" aria-label="{label}">' + ''.join(inner) + '</svg>'
def wall(x0, x1, y): return f'<path class="wall" d="M{f1(x0)} {f1(y)}H{f1(x1)}"/>'

# ---- people
def reach(name, s, side=20):
    """How far somebody's doorway goes to the left and right of their feet."""
    P = [tuple(map(float, p.split())) for p in re.findall(r'-?[\d.]+ -?[\d.]+', C[name]['shadow'])]
    u = [px + py * TAN for px, py in P if py < 0]; return min(u) * s / 100 - side, max(u) * s / 100 + side
def person(name, x, y, s, answers=False, side=20, top=None):
    """(what falls on the floor, the body) for somebody with their feet at x, y; s = pixels per metre, one s for a whole slide.
    The doorway is only seen in the dark; it ends a little above the head, or at `top`."""
    c = C[name]; k = s / 100; a, b = reach(name, s, side)
    light = slab(x + a, x + b, y, -c['box'][1] * k + 34 if top is None else y - top, 'door')
    at = f'transform="translate({f1(x)} {f1(y)}) scale({k:g})"'
    return (f'<g class="{who_is(answers)}">{light}<path class="cast" {at} d="{c["shadow"]}"/></g>',
            f'<g class="body" {at}>' + ''.join(f'<path d="{d}"/>' for d in c['above']) + '</g>')
def cutout(d, x, y, s, answers=False, door=None):
    """The shadow of anything you can draw. d = its outline upright and seen from the front, in centimetres, feet at 0,0, up is minus.
    door = (left, right, height) of the light around it in pixels, measured from x, y. Without a door it is the light itself in the dark."""
    light = slab(x + door[0], x + door[1], y, door[2], 'door') if door else ''; k = s / 100
    return f'<g class="{who_is(answers)}">{light}<path class="{"cast" if door else "bar"}" transform="matrix({k:g} 0 {-1.5*TAN*k:.4f} {1.5*k:g} {f1(x)} {f1(y)})" d="{d}"/></g>'
def rank(x, s, *who, gap=44):
    """A row of people with the same gap between their doorways: (name, y[, 1 = answers]). The one who answers gets more room."""
    out = []
    for n, y, *a in who: l, r = reach(n, s); g = gap * (1.6 if a else 1); out.append((n, x - l + g - gap, y, *a)); x += r - l + 2 * g - gap
    return out
def crowd(who, s):
    """People from the back of the floor to the front; the one who answers falls last, over the others."""
    P = [(person(n, x, y, s, bool(a)), bool(a)) for n, x, y, *a in sorted(who, key=lambda p: p[2])]
    return ''.join(p[0] for p, a in P if not a) + ''.join(p[0] for p, a in P if a) + ''.join(p[1] for p, _ in P)
SOLE = 'M-1.2-15.2C2.6-15.4 5-12.6 5.1-8.6 5.2-5.2 4.2-2.6 4 .6L-3.6.9C-3.8-2-5-4.6-5.1-8-5.2-12.2-3.6-15-1.2-15.2Z M-3.5 3.6L4 3.3C4.6 6.2 4.6 8.6 4.1 10.8 3.6 12.9 2.2 14 .4 14.1-1.6 14.2-3 13-3.5 10.8-4 8.4-3.9 6-3.5 3.6Z'
def stand_here(x, y, k):
    """Painted on the floor: somebody has to stand here. k = pixels per centimetre."""
    return ''.join(f'<path class="paint" transform="translate({f1(x + d*k*7.4)} {f1(y)}) scale({f1(-d*k)} {f1(k)}) rotate(-7)" d="{SOLE}"/>' for d in (-1, 1))

# ---- a page: it leans, its words stand upright
def hands(name, y, s, grip=.1): return y + C[name]['box'][1] * s / 100 + grip * s        # where a page rests on raised hands
def page(x0, x1, foot, top, answers=False): return f'<g class="{who_is(answers)}">{slab(x0, x1, foot, foot - top, "page")}</g>'
def inside(x0, x1, foot, top, pad=34):
    """The upright box for words or a picture inside a page: left, top, width."""
    d = (foot - top) * TAN; return f'left:{f1(x0 + d + pad)}px;top:{f1(top + pad)}px;width:{f1(x1 - x0 - d - 2*pad + 10)}px'
def held(name, x, y, s, x0, x1, top, answers=False, side=46, foot=None):
    """Somebody holds up a page. Returns (page and shadow, body, style of the box inside the page)."""
    foot = foot or hands('holds', y, s); fall, body = person(name, x, y, s, answers, side, top=foot - 1)
    return fall + page(x0, x1, foot, top, answers), body, inside(x0, x1, foot, top)      # the page lies over the hands, in both modes
def way(parts, x0, px, foot, top, stop=False):
    """One page whose length is time. parts = [(units, held)]: a held stretch is page, any other stays bare floor; px = pixels per unit.
    Draw it over whoever holds it. Returns (floor, [(left, right, middle of the words) of each stretch])."""
    lean = (foot - top) * TAN; out = cuts = ''; ends = []; x = x0; before = False
    edge = lambda x, cls, d: f'<path class="{cls}" d="M{f1(x - d*TAN)} {f1(foot + d)}L{f1(x + lean + d*TAN)} {f1(top - d)}"/>'
    for n, kept in parts:
        a, x = x, x + n * px; ends.append((a, x, (a + x + lean) / 2))
        if kept: out += page(a, x, foot, top, True)
        if kept and before: cuts += edge(a, 'cut', 2)
        before = kept
    return out + cuts + (edge(x + 10, 'stop', 22) if stop else ''), ends

def picture(src, alt, ref, x0, foot, top, ratio, pad=34):
    """A photograph or screenshot lies straight and whole in a page cut to its measure; ratio = width / height.
    Returns (x1 of that page, the figure with its reference). Give x1 to held() or page()."""
    h = foot - top - 2*pad - 40; x1 = x0 + h*ratio + (foot - top)*TAN + 2*pad - 10
    return x1, f'<figure style="{inside(x0, x1, foot, top, pad)}"><img src="{src}" alt="{alt}" style="height:{f1(h)}px"><figcaption>{ref}</figcaption></figure>'

# ---- figures: a bar falls from the line; only a loss lies below it
def chart(data, zero=800, tall=540, cyan=None, bad=None, target=None, says='', wide=100, x0=118, x1=None):
    """data = [(name, value)] or [(name, earlier, now)]. `tall` = pixels for the largest value. cyan = the name that answers,
    bad = the name that is the trouble (never both). target = ('reach' or 'under', value), says = its words. Returns (floor, labels, pixels per unit, step)."""
    now = lambda d: d[-1]; big = max([abs(v) for d in data for v in d[1:]] + ([target[1]] if target else [])); unit = tall / big
    x1 = x1 or 1802 - TAN * unit * max(0, *data[-1][1:], target[1] if target else 0)      # the last one leans too, and must stay on the slide
    step = (x1 - x0 - wide) / (len(data) - 1); floor = labels = ''; dec = max((len(str(v).split('.')[1]) if '.' in str(v) else 0) for d in data for v in d[1:]); num = lambda v: f'{v:.{dec}f}'.replace('-', '−')
    for i, d in enumerate(data):
        x, v, who = x0 + i * step, now(d), who_is(d[0] == cyan); lw = min(step, 300); left = f1(x + wide/2 - lw/2); paint = ''
        old = f'<i>{num(d[1])}</i> ' if len(d) == 3 else ''; lab = lambda top, c='': f'<p class="lab{c}" style="left:{left}px;top:{f1(top)}px;width:{f1(lw)}px"><b>{old}{num(v)}</b>{d[0]}</p>'
        if v < 0:      # nothing stands there: what is owed is painted on the floor
            q = -v * unit; floor += f'<path class="owed" d="M{f1(x+wide-4*TAN)} {zero+4}L{f1(x+wide-q*TAN)} {f1(zero+q)}H{f1(x-q*TAN)}L{f1(x-4*TAN)} {zero+4}"/>'; labels += lab(zero - 112, ' below'); continue
        h = v * unit; t = target[1] * unit if target else 0
        if len(d) == 3: floor += f'<g class="other">{slab(x, x + wide*.42, zero, d[1]*unit, "band")}</g><g class="{who}">{slab(x + wide*.42, x + wide, zero, h, "bar")}</g>'
        elif d[0] == bad: floor += slab(x, x + wide, zero, h, 'paint')
        elif target and target[0] == 'under' and h > t: floor += f'<g class="{who}">{slab(x, x + wide, zero, t, "bar")}</g>' + slab(x + t*TAN, x + wide + t*TAN, zero - t, h - t, 'paint')
        else: floor += f'<g class="{who}">{slab(x, x + wide, zero, h, "bar")}</g>'
        if target and target[0] == 'reach' and h < t: paint = slab(x + h*TAN, x + wide + h*TAN, zero - h, t - h, 'short')
        floor += paint; labels += lab(zero + 18)
    if target: floor += wall(104, 1816, zero - target[1]*unit); labels += f'<p class="line" style="top:{f1(zero - target[1]*unit - 48)}px">{says}</p>'
    return floor + wall(104, 1816, zero), labels, unit, step

# ---- the page
def head(title):
    """The heading of any slide but the opening: one line up to 64 characters, two smaller lines up to 130. Longer than that is a paragraph."""
    n = len(re.sub('&[^;]+;', '-', title)); return f'<h2{"" if n <= 50 else " class=long" if n <= 64 else " class=longer"}>{title}</h2>'
class Deck:
    def __init__(self, title, theme='light'): self.title, self.theme, self.slides = title, theme, []
    def slide(self, title, body, cls, notes=''):
        """notes = what the speaker says; the package reads them from the slide."""
        if notes: body += f'\n<aside class="notes" hidden>{notes}</aside>'
        self.slides.append(f'<section class="slide {cls}{"" if self.slides else " active"}" data-title="{title}">\n{body}\n</section>')
    def opening(self, title, sub, who, s, notes=''):
        n = len(re.sub('&[^;]+;', '-', title)); size = '' if n <= 48 else ' class="long"' if n <= 76 else ' class="longer"'
        self.slide(title, svg('A floor seen from straight above. People stand and walk about; one of them has a hand up, and only that one is cyan.', crowd(who, s), bleed=True) + f'''
<header><h1{size}>{title}</h1>
<p class="sub">{sub}</p></header>
<img class="mark on-light" src="images/wordmark-on-light.svg" alt="SmoothOperator.ai"><img class="mark on-dark" src="images/wordmark-on-dark.svg" alt="SmoothOperator.ai">''', 'opening', notes)
    def write(self, path):
        nl, page = '\n', Path(path)    # the viewing distance you wrote on the page's <body> stays there
        distance = re.search(r'<body[^>]*?(\sdata-viewing-distance=(?:"[^"]*"|[^\s">]+))', page.read_text()) if page.exists() else None
        page.write_text(f'''<!doctype html>
<html lang="en" data-theme="{self.theme}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{self.title}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="runtime/deck-stage.css">
<style>
{(HERE / 'style.css').read_text().strip()}
</style></head>
<body data-web-slides-studio{distance[1] if distance else ""}>
<div class="deck-viewport"><main class="deck-stage" aria-live="polite">
{nl.join(self.slides)}
</main></div>
<script src="runtime/deck-stage.js"></script>
</body></html>
''')
