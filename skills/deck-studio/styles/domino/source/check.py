#!/usr/bin/env python3
"""Recomputes every number in deck.html from the links written in it. No packages. Run: python3 source/check.py"""
import re, heapq, itertools, datetime, pathlib, html
D = html.unescape((pathlib.Path(__file__).resolve().parent.parent / 'deck.html').read_text()); D = D[:D.index('</main>')]
S = dict(re.findall(r'<section class="slide[^>]*?id="(s\d)">(.*?)</section>', D, re.S)); fails = 0
def ok(what, a, b):
    global fails; good = a == b; fails += not good; print('ok  ' if good else 'BAD ', what, a, '' if good else f'should be {b}')
def text(s): return re.sub(r'\s+', ' ', re.sub(r'<aside.*?</aside>|<[^>]+>', ' ', s, flags=re.S))
def links(s): return [(a.strip(), b.strip(), int(n)) for l in re.findall(r'data-links="([^"]*)"', s) for a, b, n in re.findall(r'([^;>]+)>\s*([^;]+?)\s+(\d+)(?=\s|;|$)', l)]
E = links(S['s3']); N = {x for e in E for x in e[:2]}
def fall(start, cut=()):
    T, q = {start: 0}, [(0, start)]
    while q:
        t, a = heapq.heappop(q)
        for x, y, n in E:
            if x == a and (x, y) not in cut and t + n < T.get(y, 1e9): T[y] = t + n; heapq.heappush(q, (t + n, y))
    return T
clock = lambda m: f'{9 + (2 + m) // 60}:{(2 + m) % 60:02}'
W = 'none one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split()
AB = fall('Address book'); C = 'Checkout'; pushers = {s: fall(s)[C] for s in N if s != C and C in fall(s)}
ok('blocks on the floor', len(re.findall(r'<b style', S['s3'])), len(N)); ok('services', len(N), 20); ok('links', len(E), 20)
for k in ('s2', 's6', 's8'):
    for l in links(S[k]): ok(f'{k}: {l[0]} > {l[1]}', l in E, True)
ok('cover: pieces', int(re.search(r'data-run="(\d+)"', S['s1'])[1]), AB[C]); ok('cover: words', W[AB[C]].capitalize() in S['s1'], True)
for n, t in (('Address book', '9:02'), ('Slots', '9:08'), (C, '9:17')): ok(f's2: {n} falls at', t in S['s2'] and clock(AB[n]), t)
at = int(re.search(r'data-at="(\d+)"', S['s2'])[1]); ok('s2: the picture stops at', clock(at), '9:11'); ok('s2: gone, left', (W[at - AB['Slots']], W[AB[C] - at]), ('three', 'six'))
ok('s3: down', W[len(AB)], 'eleven'); ok('s3: last', (clock(max(AB.values())), max(AB, key=AB.get)), ('9:35', 'Driver app'))
rows = re.findall(r'<tr><th>([^<]+)</th><td>(\d+)</td><td><svg data-run="(\d+)" data-of="(\d+)".*?aria-label="(\d+)', S['s4'])
ok('s4: rows', {r[0]: int(r[1]) for r in rows}, pushers); ok('s4: drawn as written', all(r[1] == r[2] == r[4] and r[3] == '31' for r in rows), True); ok('s4: sorted', [int(r[1]) for r in rows], sorted(pushers.values(), reverse=True))
ok('s4, s6: words', ('Eight services' in S['s4'], 'Seven others' in S['s6']), (len(pushers) == 8, len(pushers) == 8))
ok('s6: still fall with the gap', set(fall('Address book', {('Slots', C)})), {'Address book', 'Slots', 'Vans', 'Driver app'})
picks, days = [], 0
for cls, a, b, start, tally, n, t, stops, dd in re.findall(r'<tr( class=pick)?><th><span>(.+?) → (.+?)</span></th><td>.*?</td><td>(.*?)</td><td><svg data-tally="([^"]+)".*?<b>(\d+)</b> to <b>(\d+)</b></td><td class="n">(\w+)[^<]*</td><td class="n">(\d+)</td></tr>', S['s7']):
    cut = {(a, b)}; assert any(e[:2] == (a, b) for e in E); now, then = len(fall(start)), len(fall(start, cut))
    ok(f's7: {a} → {b}', (int(n), int(t), tally, stops), (now, then, f'{then} down, {now - then} up', str(k) if (k := sum(C not in fall(p, cut) for p in pushers)) else 'none'))
    if cls: picks.append((a, b)); days += int(dd)
cut = set(picks); ok('three gaps: days', days, 19); ok('three gaps: pushers left', sum(C in fall(p, cut) for p in pushers), 0)
ok('worst fall, today and after', (max(len(fall(s)) for s in N), max(len(fall(s, cut)) for s in N)), (11, 6)); ok('s8: gaps', {tuple(x.strip() for x in g.rsplit(' ', 1)[0].split('>')) for g in re.search(r'data-gaps="([^"]+)"', S['s8'])[1].split(';')}, cut)
d = datetime.date(2026, 11, 24); ok('24 November', d.strftime('%A'), 'Tuesday'); ok('12 November', datetime.date(2026, 11, 12).strftime('%A'), 'Thursday'); left = days - 1
while left: d += datetime.timedelta(1); left -= d.weekday() < 5
ok('last of 19 working days', d.strftime('%A %-d %B'), 'Friday 18 December')
print('\nAll numbers follow from the links.' if not fails else f'\n{fails} wrong.'); raise SystemExit(bool(fails))
