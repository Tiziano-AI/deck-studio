"""Writes ../deck.html. Every number that is drawn comes from the lists below; change a list and run `python3 build.py`."""
import math, pathlib, re
from reed import band, ellipse, bezier, path, plain, reeded, shine, rays

ORANGE, COBALT, LEAF, INK, SAGE, CREAM = '#f26a0a', '#1238c9', '#2f7a2a', '#10201f', '#b9cfbf', '#efe9dc'

# ------------------------------------------------------------------ facts
GLASSES = [  # name, picture, daylight %, knew Wilf at 1 m, at 40 cm, mm, £ per m2, weeks
    ('Clear', 'Clear', 91, 10, 10, 6, 62, 1), ('Reed 6', 'Reed6', 89, 7, 8, 6, 94, 2), ('Reed 20', 'Reed20', 88, 2, 2, 8, 118, 3),
    ('Block 16', 'Block16', 84, 1, 1, 8, 131, 4), ('Rain', 'Rain', 87, 4, 6, 10, 88, 2), ('Satin', 'Satin', 78, 0, 6, 6, 79, 1)]
WINDOWS, PANE, FITTING = 36, .5, 85                      # windows, square metres each, £ to fit one
BLINDS = [('8 am', 35), ('10 am', 31), ('noon', 29), ('2 pm', 30), ('4 pm', 33), ('6 pm', 36), ('8 pm', 36), ('10 pm', 35)]
STEPS = {'Reed 20': [(100, 2), (40, 2), (10, 5)], 'Satin': [(100, 0), (40, 6), (10, 9)]}
SMEAR = .088                                             # satin: a hard edge spreads over this share of the distance (measured, see README)

area = WINDOWS*PANE
glass_cost = {g[0]: round(g[6]*area) for g in GLASSES}
total = glass_cost['Reed 20'] + WINDOWS*FITTING
flat = total/WINDOWS
one_reed = abs(rays()[-1][0] + 400*rays()[-1][1])*2/10     # cm of the room one reed shows at 40 cm
assert flat == int(flat) and STEPS['Reed 20'][0][1] == GLASSES[2][3] and STEPS['Satin'][1][1] == GLASSES[5][4]

# ------------------------------------------------------------------ 1 the shelf
def shelf():
    px, mid = 1710*.1735, 960
    names = ''.join(f'<p class="name" style="left:{mid + (i-2.5)*px - 140:.0f}px">{g[0]}</p>' for i, g in enumerate(GLASSES))
    return f'''<img class="full" src="images/row.jpg" alt="Six panes side by side on a shelf, each with the same blue cup and two clementines behind it">
<h1 style="left:80px;top:44px;font-size:115px;line-height:130px">Can we let the light in<br>and keep the neighbours out?</h1>
{names}
<p class="b" style="left:90px;top:966px;width:1740px;text-align:center">Six glasses for the {WINDOWS} bathroom windows at Quillon Court</p>'''

# ------------------------------------------------------------------ 2 the blinds: one slat, one bathroom
def blinds():
    top, pitch, w, gap, x0 = 330, 15, 190, 34, 83
    svg, words = '', ''
    for i, (hour, n) in enumerate(BLINDS):
        x, h = x0 + i*(w+gap), WINDOWS*pitch; hot = hour == 'noon'; c, dark = (ORANGE, '#a83a00') if hot else (COBALT, '#0b2590')
        svg += f'<rect x="{x-12}" y="{top-12}" width="{w+24}" height="{h+24}" fill="#dfe7da"/><rect x="{x}" y="{top}" width="{w}" height="{h}" fill="#fff6dc"/>'
        svg += f'<path fill="{c}" d="{"".join(f"M{x} {top+k*pitch+1}h{w}v{pitch-3}h-{w}z" for k in range(n))}"/>'
        svg += f'<path fill="{dark}" d="{"".join(f"M{x} {top+k*pitch+pitch-5}h{w}v3h-{w}z" for k in range(n))}"/>'
        svg += f'<rect x="{x-22}" y="{top+h+12}" width="{w+44}" height="14" fill="{CREAM}"/><rect x="{x-22}" y="{top+h+26}" width="{w+44}" height="6" fill="#8fa898"/>'
        k = ' hot' if hot else ''
        words += f'<p class="v{k}" style="left:{x-20}px;top:{top+h+40}px;width:{w+40}px">{n}</p><p class="h{k}" style="left:{x-20}px;top:{top+h+116}px;width:{w+40}px">{hour}</p>'
    return f'''<svg viewBox="0 0 1920 1080" role="img" aria-label="Eight windows, one for each count, with a slat drawn for every blind that was down">{svg}</svg>
<h1 style="left:70px;top:56px;font-size:104px;line-height:108px">At noon, {dict(BLINDS)['noon']} of {WINDOWS}<br>blinds are down.</h1>
<p class="b" style="left:1206px;top:74px;width:640px">Every bathroom looks onto the shared walkway. Each slat is one blind down, counted on Tuesday 12 January 2027.</p>
{words}'''

# ------------------------------------------------------------------ 3 inside and outside: a flat drawing, no picture
def cup_shapes():
    cup = [(610, 640), (1070, 640), (1000, 1090), (690, 1090)]
    leaf_l = bezier((842, 236), (760, 90), (600, 110), (510, 190)) + bezier((510, 190), (610, 250), (740, 280), (842, 236))
    leaf_r = bezier((842, 236), (850, 80), (980, 20), (1110, 60)) + bezier((1110, 60), (1080, 190), (960, 270), (842, 236))
    rib_l = bezier((842, 238), (740, 190), (640, 170), (510, 190)) + bezier((510, 190), (640, 180), (740, 202), (842, 246))
    rib_r = bezier((840, 236), (900, 150), (1000, 90), (1110, 60)) + bezier((1110, 60), (1005, 100), (908, 158), (848, 240))
    shapes = [('#c14e00', ellipse(1176, 938, 168, 160)), (ORANGE, ellipse(1166, 928, 158, 150)), ('#6b5a2b', [(1206, 786), (1216, 790), (1240, 742), (1228, 738)]),
            ('#c14e00', ellipse(840, 456, 220, 218)), (ORANGE, ellipse(829, 450, 209, 211)), ('#6b5a2b', [(833, 180), (851, 180), (850, 250), (836, 250)]),
            (LEAF, leaf_l), (LEAF, leaf_r), ('#7fae5a', rib_l), ('#7fae5a', rib_r),
            (COBALT, cup), ('#0b2590', [(985, 640), (1070, 640), (1000, 1090), (935, 1090)]), ('#3f60e8', [(600, 622), (1080, 622), (1076, 652), (604, 652)])]
    return [(c, band([(x + 112, y) for x, y in p], 0, 1080)) for c, p in shapes]

def two_sides():
    seam, pitch, last = 960, 66, 960 + 7*66
    s = cup_shapes()
    return f'''<svg viewBox="0 0 1920 1080" role="img" aria-label="A blue cup with clementines. The left half is plain to see, the right half is cut into slices by reeded glass">
<rect width="960" height="1080" fill="{CREAM}"/><rect x="960" width="960" height="1080" fill="{SAGE}"/>
{plain(s, 0, seam)}{reeded(s, seam, last, pitch, 1.7)}{shine(seam, last, pitch, 1080, 'reed3')}<rect x="{last}" y="0" width="5" height="1080" fill="#e9f2ea"/></svg>
<h2 style="left:70px;top:64px">Inside</h2>
<p class="r" style="left:70px;top:170px;width:540px">“I brush my teeth by electric light at noon. The window faces south, and I haven’t seen sky in it since we moved in. If I lift the blind, half the building walks past my toothbrush. So it’s down.”</p>
<p class="r" style="left:70px;top:{170+7*55+26}px;width:500px"><b>Oona</b>, number 22</p>
<h2 style="left:1464px;top:64px">Outside</h2>
<p class="r" style="left:1464px;top:170px;width:400px">“I carry my shopping past those windows and look at my feet. I don’t want to see anybody’s bathroom. I’d like to see a light on, and that somebody’s in, and nothing more.”</p>
<p class="r" style="left:1464px;top:{170+9*55+26}px;width:390px"><b>Wilf</b>, number 7</p>'''

# ------------------------------------------------------------------ 4 the test
def test():
    return '''<img class="full" src="images/macro.jpg" alt="A clementine in a blue cup rises above a low pane of reeded glass; behind the glass the cup and a second clementine break into slices">
<h1 style="left:930px;top:56px;font-size:104px;line-height:120px">Same cup, same<br>light. Only the<br>glass changes.</h1>
<p class="b" style="left:936px;top:436px;width:900px">Two clementines, 8 cm behind every pane.</p>'''

# ------------------------------------------------------------------ 5 three distances
def steps():
    x0, w, h = 338, 530, 276; out = ''
    for r, (name, row) in enumerate(STEPS.items()):
        y = 296 + r*394
        out += f'<h2 style="left:70px;top:{y-8}px;font-size:56px">{name}</h2>'
        for i, (cm, n) in enumerate(row):
            hot = ' hot' if name == 'Satin' and cm == 40 else ''
            out += f'<img src="images/step-{name.replace(" ", "")}-{cm}.jpg" alt="The cup {cm} cm behind {name}" style="left:{x0+i*w}px;top:{y}px;width:{w-8}px;height:{h}px">'
            out += f'<p class="n{hot}" style="left:{x0+i*w+4}px;top:{y+h+4}px;width:{w-20}px"><b>{n} of 10</b> knew him</p>'
    heads = ''.join(f'<p class="d" style="left:{x0+i*w+4}px;top:240px"><b>{a}</b> {b}</p>' for i, (a, b) in enumerate([('1 metre,', 'as in the brochure'), ('40 cm,', 'at the basin'), ('10 cm,', 'nose to the glass')]))
    return f'''<h1 style="left:66px;top:28px;font-size:86px;line-height:98px">Satin hides you at a metre.<br>You wash at forty centimetres.</h1>
{heads}{out}
<p class="s" style="left:1480px;top:46px;width:390px">Wilf stood where the cup stands. Ten neighbours said who they saw.</p>'''

# ------------------------------------------------------------------ 6 why: seen from above, to scale
def why():
    K, X, PALE = 1.4, 420, '#fffbea'                     # px per mm; where the back of the glass stands; the colour of a line of sight
    def cup(d, y):                                       # the still life from above, its middle d mm behind the glass
        x = X + d*K; leaf = ''
        for ang, ln in ((205, 60), (300, 62), (70, 48)):
            a, n = math.radians(ang), math.radians(ang + 90); q = lambda t, w: f'{x + (math.cos(a)*t*ln + math.cos(n)*w)*K:.0f} {y + (math.sin(a)*t*ln + math.sin(n)*w)*K:.0f}'
            leaf += f'<path fill="{LEAF}" d="M{q(.05, 0)}C{q(.3, 22)} {q(.75, 18)} {q(1, 0)}C{q(.75, -18)} {q(.3, -22)} {q(.05, 0)}Z"/><path stroke="#7fae5a" stroke-width="3" d="M{q(.1, 0)}L{q(.9, 0)}"/>'
        return (f'<circle cx="{x+12*K:.0f}" cy="{y+62*K:.0f}" r="{31*K:.0f}" fill="{ORANGE}"/><circle cx="{x+20*K:.0f}" cy="{y+66*K:.0f}" r="5" fill="#6b5a2b"/>'
                f'<circle cx="{x:.0f}" cy="{y}" r="{42.5*K:.1f}" fill="{COBALT}"/><circle cx="{x:.0f}" cy="{y}" r="{37*K:.1f}" fill="{ORANGE}"/>{leaf}<circle cx="{x:.0f}" cy="{y}" r="6" fill="#6b5a2b"/>')
    def section(y0, y1, mid=None):                       # the glass, cut through: satin 6 mm; Reed 20 8 mm, of which 3.4 mm is relief
        p, t, r = 20*K, (6 if mid is None else 4.6)*K, 16.4*K
        if mid is None: d = f'M{X} {y0}V{y1}H{X-t:.1f}V{y0}Z'
        else:                                            # one reed centred on mid, the others above and below, cut at the band
            face = [(X - t - (math.sqrt(r*r - v*v) - (r - 3.4*K)), mid + k*p + v) for k in range(-9, 10) for v in [(j/12 - .5)*p for j in range(13)]]
            d = path(band([(X, face[0][1])] + face + [(X, face[-1][1])], y0, y1))
        return f'<path d="{d}" fill="#a9dcc9" stroke="{INK}" stroke-width="2.5"/>'
    a0, a1, b0, b1 = 176, 592, 608, 1080; ya, yb = (a0+a1)/2, b0 + 166
    fan, ends = '', []
    for h, slope in rays(n=13):
        y = ya + (h + 400*slope)*K; ends.append(y); fan += f'M0 {ya+h*K:.1f}H{X-9}L{X} {ya+h*K:.1f}L{X+400*K:.0f} {y:.1f}'
    weave = ''
    for k in range(-9, 10):
        for h, m in rays(n=5):                           # the neighbouring reeds, faint, cut at the band
            y, dy = ya + (k*20 + h)*K, m*400*K; cut = [u for u in ((a0 - y)/dy, (a1 - y)/dy) if 0 < u < 1] if dy else []
            u0, u1 = (0 if a0 <= y <= a1 else min(cut, default=2)), (1 if a0 <= y + dy <= a1 else max(cut, default=-1))
            if k and u0 < u1: weave += f'M{X+400*K*u0:.0f} {y+dy*u0:.1f}L{X+400*K*u1:.0f} {y+dy*u1:.1f}'
    p4, p10 = X + 400*K, X + 1000*K; half = lambda mm: mm*SMEAR/2*K
    top, low = min(ends), max(ends)
    svg = (f'<rect y="{a0}" width="1920" height="{a1-a0}" fill="#7ba491"/><rect y="{b0}" width="1920" height="{b1-b0}" fill="#7ba491"/>'
           f'<path d="{weave}" fill="none" stroke="{PALE}" stroke-width="2" stroke-opacity=".3"/>{section(a0, a1, ya)}'
           f'<path d="{fan}" fill="none" stroke="{PALE}" stroke-width="3.5"/><path d="M{p4:.0f} {top:.0f}V{low:.0f}M{p4-14:.0f} {top:.0f}h28M{p4-14:.0f} {low:.0f}h28" stroke="{INK}" stroke-width="4"/>'
           + cup(400, ya) + cup(400, yb) + cup(1000, yb)
           + f'<path d="M0 {yb-2}H{X}L{p10:.0f} {yb-half(1000):.1f}V{yb+half(1000):.1f}L{X} {yb+2}H0Z" fill="{PALE}" fill-opacity=".82"/>'
           + ''.join(f'<path d="M{x:.0f} {yb-half(d):.1f}V{yb+half(d):.1f}M{x-12:.0f} {yb-half(d):.1f}h24M{x-12:.0f} {yb+half(d):.1f}h24" stroke="{INK}" stroke-width="4"/>' for x, d in ((p4, 400), (p10, 1000))))
    svg += section(b0, b1)
    return f'''<svg viewBox="0 0 1920 1080" role="img" aria-label="Two sections seen from above, to scale. Lines of sight through one reed cross and fan out over {one_reed:.0f} cm at the cup. A line of sight through satin widens slowly: {400*SMEAR/10:.1f} cm at 40 cm, {1000*SMEAR/10:.0f} cm at a metre">{svg}</svg>
<h1 style="left:66px;top:26px;font-size:96px;line-height:120px">Reeds repeat you. Satin smears you.</h1>
<p class="d" style="left:70px;top:{a0+24}px;width:320px"><b>Reed 20</b><br>from above, to scale</p>
<p class="d" style="left:{p4+28:.0f}px;top:{top-10:.0f}px;width:200px"><b>{one_reed:.0f} cm</b></p>
<p class="b" style="left:1230px;top:{a0+96}px;width:620px"><b>Each reed is a lens.</b> At the basin one reed takes in {one_reed:.0f} cm of the room, so the whole cup fits into 2 cm of glass. The next reed shows it all again.</p>
<p class="d" style="left:70px;top:{b0+24}px;width:320px"><b>Satin</b></p>
<p class="d" style="left:{p4-260:.0f}px;top:{b0+24}px;width:520px;text-align:center">At 40 cm, a <b>{400*SMEAR/10:.1f} cm</b> smear</p>
<p class="d" style="left:1330px;top:{b0+24}px;width:530px;text-align:right">At 1 metre, a <b>{1000*SMEAR/10:.0f} cm</b> smear</p>
<p class="b" style="left:1130px;top:{yb+66:.0f}px;width:600px"><b>Satin spreads each line of sight.</b> At the basin the smear is narrower than the cup, so you still see a cup. At a metre it’s as wide as the cup.</p>'''

# ------------------------------------------------------------------ 7 the table
def table():
    y0, h, body = 232, 117, ''
    pics = ''.join(f'<img src="images/strip-{g[1]}.jpg" alt="The cup behind {g[0]}" style="left:0;top:{y0+i*h}px;width:460px;height:{h}px">' for i, g in enumerate(GLASSES))
    for name, _, light, far, near, mm, price, weeks in GLASSES:
        cls = ' class="pick"' if name == 'Reed 20' else ''
        ok = lambda v: f'<b>{v} of 10</b>' if v < 3 else f'{v} of 10'
        body += f'<tr{cls}><th>{name}</th><td>{light}%</td><td>{far} of 10</td><td>{ok(near)}</td><td>{mm} mm</td><td>£{price}</td><td>£{glass_cost[name]:,}</td><td>{weeks}</td></tr>\n'
    return f'''<h1 style="left:54px;top:40px;font-size:92px;line-height:100px">Six panes, one view</h1>
{pics}
<table style="left:460px;top:{y0-88}px"><colgroup><col style="width:215px"><col style="width:155px"><col style="width:200px"><col style="width:195px"><col style="width:165px"><col style="width:145px"><col style="width:195px"><col style="width:190px"></colgroup>
<thead><tr><th></th><th>Daylight<br>through</th><th>Knew Wilf<br>at 1 metre</th><th>Knew Wilf<br>at 40 cm</th><th>Thick</th><th>Square<br>metre</th><th>Glass only<br>for {WINDOWS}</th><th>Weeks<br>to wait</th></tr></thead>
<tbody>{body}</tbody></table>
<p class="s" style="left:1064px;top:34px;width:800px;text-align:right">Each window is half a square metre, £{FITTING} to fit.<br>Reed 20, fitted: £{total:,}, or £{flat:.0f} a flat.</p>
<p class="b" style="left:54px;top:{y0+6*h+20}px;width:1810px"><b>Our rule: fewer than 3 in 10 at the basin, 40 cm away, then the most daylight.</b><br>Two glasses pass. Reed 20 is the brighter one, the cheaper one and a week sooner.</p>'''

# ------------------------------------------------------------------ 8 after dark
def night():
    return f'''<img class="full" src="images/night.jpg" alt="Two lit bathroom windows after dark. One has its blind down. Through the other, glazed with Reed 20, somebody in a blue dressing gown stands in slices behind the cup and clementines">
<h1 style="left:74px;top:84px;font-size:134px;line-height:138px">Choose<br>Reed 20.<br>Keep the<br>blind.</h1>
<p class="b" style="left:84px;top:686px;width:640px">At the basin, {STEPS["Reed 20"][1][1]} in 10 knew Wilf.<br>At 10 cm, {STEPS["Reed 20"][2][1]} in 10 did.</p>
<p class="b" style="left:84px;top:828px;width:680px"><b>£{flat:.0f} a flat, glass and fitting.</b><br>Vote on Thursday 11 March, 7 pm,<br>in the laundry room.</p>'''

CSS = '''@font-face{font-family:"Proza Libre";src:url("fonts/ProzaLibre-Medium.ttf");font-weight:500}
@font-face{font-family:"Proza Libre";src:url("fonts/ProzaLibre-ExtraBold.ttf");font-weight:800}
:root{--ink:#10201f;--sage:#b9cfbf;--cream:#efe9dc;--cobalt:#1238c9;--orange:#f26a0a;--rust:#9c3500}
.slide{background:var(--sage);color:var(--ink);font:500 32px/46px "Proza Libre",sans-serif}
.slide h1,.slide h2,.slide p,.slide img,.slide svg,.slide table{position:absolute;margin:0}
.slide svg{left:0;top:0;width:1920px;height:1080px}.slide b,.slide h1,.slide h2{font-weight:800}
.full{left:0;top:0;width:1920px;height:1080px}
h1{letter-spacing:-.018em;white-space:nowrap}h2{font-size:72px;line-height:80px;letter-spacing:-.012em}
.b{font-size:34px;line-height:48px}.r{font-size:38px;line-height:55px}.s{font-size:32px;line-height:42px}.d{font-size:32px;line-height:44px}
.name{top:822px;width:280px;text-align:center;font-size:48px;line-height:58px;font-weight:800}
.v{text-align:center;font-size:66px;line-height:76px;font-weight:800}.h{text-align:center;font-size:32px;line-height:40px}
.n{font-size:36px;line-height:58px}.n b{font-size:48px}.hot{color:var(--rust)}
table{border-collapse:collapse;table-layout:fixed;width:1460px}
th,td{padding:0;text-align:right;font-size:36px;line-height:44px;font-weight:500}thead th{height:88px;vertical-align:bottom;padding-bottom:12px;font-size:28px;line-height:32px}
th:last-child,td:last-child{padding-right:64px}
tbody tr{height:117px}tbody td,tbody th{border-top:2px solid #b3b4a3;vertical-align:middle}tbody th{text-align:left;padding-left:36px;white-space:nowrap;font-weight:800;font-size:40px}
.pick td,.pick th{background:var(--sage);font-weight:800;color:#9c3500}
.paper{background:var(--cream)}.dark{background:#001d20;color:#f6efdf}'''

NOTES = [f'Everything here is invented. Let people look along the shelf before you say anything.',
 'The blinds are down even at the brightest hour of the day. Two counts reach all 36.',
 'Read both aloud, one after the other. Neither of them wants what they have now.',
 'The rule of the whole deck: one thing changes, so what you see is the glass.',
 'Ask which picture shows a cup before you read out the numbers. The cup and Wilf stood at the same three distances. The brochure measures at one metre.',
 f'Drawn to scale: the cup is 8.5 cm across, a reed 2 cm wide. The smear is measured on the picture’s own satin: about {SMEAR*100:.0f} cm for each metre behind it.',
 f'Eighteen square metres of glass. {WINDOWS} × £{FITTING} is £{WINDOWS*FITTING:,} for fitting, plus £{glass_cost["Reed 20"]:,} for Reed 20.',
 'The person in the window stands 40 cm behind the glass, at the basin. Leave this up while people ask questions.']

SLIDES = [('Can we let the light in', shelf), ('29 of 36 blinds are down', blinds), ('Inside and outside', two_sides), ('Only the glass changes', test),
          ('Three distances', steps), ('Reeds repeat, satin smears', why), ('Six panes, one view', table), ('Keep the blind', night)]

page = pathlib.Path(__file__).resolve().parent.parent/'deck.html'
# The viewing distance you wrote on the page's <body> stays there.
distance = re.search(r'<body[^>]*?(\sdata-viewing-distance=(?:"[^"]*"|[^\s">]+))', page.read_text()) if page.exists() else None

html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Behind the glass</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="runtime/deck-stage.css">
<style>
{CSS}
</style></head>
<body data-web-slides-studio{distance[1] if distance else ""}><div class="deck-viewport"><main class="deck-stage" aria-live="polite">
''' + '\n'.join(f'<section class="slide{" active" if i == 0 else ""}{" dark" if f is night else " paper" if f is table else ""}" data-title="{t}">\n{f()}\n<aside class="notes" hidden>{NOTES[i]}</aside>\n</section>' for i, (t, f) in enumerate(SLIDES)) + '''
</main></div><script src="runtime/deck-stage.js"></script></body></html>
'''
page.write_text(html)
print('deck.html', len(html), 'bytes; one reed shows', round(one_reed, 1), 'cm; total', total, 'per flat', flat, glass_cost)
