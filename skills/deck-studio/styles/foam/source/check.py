"""Recomputes what the lesson says and measures what it draws, from deck.html itself. Python 3, nothing else.
    python3 check.py        prints one line per check and stops at the first mistake"""
import datetime, html, math, pathlib, re
deck = (pathlib.Path(__file__).resolve().parent.parent / 'deck.html').read_text()
S = {int(n): body for n, body in re.findall(r'<section[^>]*id="s(\d)"[^>]*>(.*?)</section>', deck, re.S)}
css = deck[deck.index('<style>'):deck.index('</style>')]
words = lambda t: html.unescape(re.sub(r'\s+', ' ', re.sub(r'<aside.*?</aside>|<[^>]+>', ' ', t, flags=re.S))).strip()
px = lambda name, t: float(re.search(rf'(?<![\w-]){name}:([\d.]+)px', t)[1])
def ok(what, a, b=True):
    assert a == b, f'{what}: {a} is not {b}'
    print('ok ', what, '' if b is True else b)

DAYS = 'Mon Tue Wed Thu Fri Sat Sun'.split()
MONTHS = 'January February March April May June July August September October November December'.split()
def number(y, m, d, new):                           # Julian day number, by the old or the new calendar
    a = (14 - m) // 12; Y = y + 4800 - a; M = m + 12 * a - 3
    n = d + (153 * M + 2) // 5 + 365 * Y + Y // 4
    return n - Y // 100 + Y // 400 - 32045 if new else n - 32083
def old_date(j):
    c = j + 32082; d = (4 * c + 3) // 1461; e = c - 1461 * d // 4; m = (5 * e + 2) // 153
    return d - 4800 + m // 10, m + 3 - 12 * (m // 10), e - (153 * m + 2) // 5 + 1
def leap(y): return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)

# 1 and 2: the month, the hole and its piece
month = re.findall(r'<li( class="out")?[^>]*>(\d*)', S[1])
ok('30 days in September', len(month), 30)
kept, gone = [int(d) for out, d in month if not out], [i + 1 for i, (out, _) in enumerate(month) if out]
ok('days left out', gone, list(range(3, 14))); ok('every other day in its place', sorted(kept + gone), list(range(1, 31)))
ok('the piece carries the same days', [int(d) for d in re.findall(r'<li[^>]*>(\d+)', S[2])], gone)
ok('2 September 1752', DAYS[number(1752, 9, 2, 0) % 7], 'Wed'); ok('14 September 1752', DAYS[number(1752, 9, 14, 1) % 7], 'Thu')
ok('one night between them', number(1752, 9, 14, 1) - number(1752, 9, 2, 0), 1)

# 3: the words
home = {k: t for k, t in re.findall(r'data-home="(\w)"[^>]*>([^<]+)', S[3])}
ok('every hole has one piece', sorted(home), sorted(re.findall(r'data-hole="(\w)"', S[3])))
ends = lambda kind: {k: e for e, k in re.findall(rf'{kind}[^>]*data-ends="(\w+)" data-(?:hole|home)="(\w)"', S[3])}
ok('pieces and holes have the same ends', ends('piece loose small word'), ends('hole small word'))
ok('years Britain held out', int(home['B']), 1752 - int(home['A']))
y, m, d = 1750, 6, 1; j = number(y, m, d, 0)
ok('1 June in Dover is this day in Calais', number(1750, 6, int(home['C'].split()[0]), 1), j)

# 4: seconds
H, M = 3600, 60
over = 6 * H - (5 * H + 48 * M + 45)
ok('too much, in a year', divmod(over, 60), (11, 15)); ok('years to a day', 86400 / over, 128.0)
hole, six = (px('width', t) for t in re.findall(r'class="(?:hole|piece)" style="([^"]+)"', S[4])[:2])
ok('hole to piece, drawn', round(hole / six, 6), round((6 * H - over) / (6 * H), 6))
ok('slivers', S[4].count('<li></li>'), 128)
cell = float(re.search(r'repeat\(32,([\d.]+)px\)', css)[1]); ok('a sliver is as wide as the overhang', cell, round(six - hole, 2)); ok('a row is six hours', cell * 32, six)

# 5: the equinox (Meeus, Astronomical Algorithms, chapter 27, with a polynomial for the slowing earth)
def equinox(y):
    if y < 1000: t = y / 1000; J = 1721139.29189 + 365242.13740 * t + .06134 * t**2 + .00111 * t**3 - .00071 * t**4
    else: t = (y - 2000) / 1000; J = 2451623.80984 + 365242.37404 * t + .05169 * t**2 - .00411 * t**3 - .00057 * t**4
    T = (J - 2451545) / 36525; W = math.radians(35999.373 * T - 2.47); L = 1 + .0334 * math.cos(W) + .0007 * math.cos(2 * W)
    A = 485, 203, 199, 182, 156, 136, 77, 74, 70, 58, 52, 50, 45, 44, 29, 18, 17, 16, 14, 12, 12, 12, 9, 8
    B = 324.96, 337.23, 342.08, 27.85, 73.14, 171.52, 222.54, 296.72, 243.58, 119.81, 297.17, 21.02, 247.54, 325.15, 60.93, 155.12, 288.79, 198.04, 199.76, 95.39, 287.11, 320.81, 227.73, 15.45
    C = 1934.136, 32964.467, 20.186, 445267.112, 45036.886, 22518.443, 65928.934, 3034.906, 9037.513, 33718.147, 150.678, 2281.226, 29929.562, 31555.956, 4443.417, 67555.328, 4562.452, 62894.029, 31436.921, 14577.848, 31931.756, 34777.259, 1222.114, 16859.074
    J += .00001 * sum(a * math.cos(math.radians(b + c * T)) for a, b, c in zip(A, B, C)) / L
    if y < 500: u = y / 100; s = 10583.6 - 1014.41*u + 33.78311*u**2 - 5.952053*u**3 - .1798452*u**4 + .022174192*u**5 + .0090316521*u**6
    elif y < 1600: u = (y - 1000) / 100; s = 1574.2 - 556.01*u + 71.23472*u**2 + .319781*u**3 - .8503463*u**4 - .005050998*u**5 + .0083572073*u**6
    else: u = y - 1700; s = 8.83 + .1603*u - .0059285*u**2 + .00013336*u**3 - u**4 / 1174000
    J += .5 - s / 86400
    return old_date(int(J)), J % 1
labels = [int(d) for d in re.findall(r'>(\d+) March</p>', S[5])]; years = [int(y) for y in re.findall(r'<b>(\d+)</b></p>', S[5])]
found = [equinox(y) for y in years]
ok('equinox, day in March', labels, [d[2] for d, _ in found]); ok('none is within two hours of midnight', all(.08 < f < .92 for _, f in found))
drawn = [(int(n), px('top', st), px('height', st)) for st, n in re.findall(r'class="hole" style="([^"]+)">(\d+)<', S[5])]
ok('days slipped', [n for n, *_ in drawn], [labels[0] - d for d in labels[1:]])
ok('px a day', {h / n for n, _, h in drawn}, {56.0}); ok('one ground line', len({t + h for _, t, h in drawn}), 1)
strip = re.search(r'#s5 \.strip\{([^}]*)\}', css)[1]; ok('the strip is as long as the last hole', px('width', strip), drawn[-1][2])

# 6: leap years
tiles = [r.count('<li></li>') for r in re.findall(r'<ol class="piece in sky.*?</ol>', S[6], re.S)]
for i, n in enumerate(tiles): ok(f'{1604 + 100 * i} to {1696 + 100 * i}', n, sum(leap(y) for y in range(1601 + 100 * i, 1700 + 100 * i)))
ok('pieces out', [int(y) for y in re.findall(r'class="hole last"[^>]*>(\d+)', S[6])], [y for y in range(1700, 2001, 100) if not leap(y)])
ok('leap days in 400 years', sum(tiles) + 1, 97); ok('left over, seconds a year', round((97 / 400 - (6 * H - over) / 86400) * 86400, 6), 27.0)

# 7: the table
for row in re.findall(r'<tr><th scope="row">(.*?)</th><td>(.*?)</td><td>(.*?)</td><td><span class="hole" style="width:(\d+)px">(\d+)', S[7]):
    name, a, b, w, n = row
    (wa, da, ma, ya), (wb, db, mb, yb) = a.split(), b.split()
    A, B = number(int(ya), MONTHS.index(ma) + 1, int(da), 0), number(int(yb), MONTHS.index(mb) + 1, int(db), 1)
    ok(name, (DAYS[A % 7], DAYS[B % 7], B - A, B - number(int(yb), MONTHS.index(mb) + 1, int(db), 0) + 0 == -int(n), int(w) / int(n)), (wa, wb, 1, True, 26.0))
ask = float(re.search(r'width:(\d+)px">\?', S[7])[1]) / 26
ok('the open row', {int(ask)}, {number(y, 7, 1, 0) - number(y, 7, 1, 1) for y in range(1801, 1900)})

# 8: February 2100
ok('29 February 2100', leap(2100), False); ok('it starts on', DAYS[datetime.date(2100, 2, 1).weekday()], 'Mon'); ok('it ends on', DAYS[datetime.date(2100, 2, 28).weekday()], 'Sun')
ok('28 days in the slab', [int(d) for d in re.findall(r'<li[^>]*>(\d+)', S[8])], list(range(1, 29)))
print('\nall right')
