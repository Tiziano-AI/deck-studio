"""Write ../deck.html, the umbrella deck: python3 build.py. The drawing is in kit.py, the look in style.css."""
from kit import *
D = Deck('Who pays for the umbrella that never came back?')

# ---- 1  opening: only people
D.opening('Who pays for the umbrella that never came back?', 'Drizzle &amp; Daughters, umbrella hire',
          rank(478, 158, ('case', 1012), ('answers', 976, 1), ('child', 1030), ('phone', 984), ('bike', 1022), gap=38) + rank(1056, 158, ('trolley', 508), ('chair', 474), ('hips', 502), gap=22), 158,
    'We hire out umbrellas, and some never come back. Who pays, and who among us says so?')

# ---- 2  the answer: claim, passage, person, doubt. The claim carries its source's exception
y = 762; fall, body, box = held('holds', 470, y, 138, 122, 1012, 44, True)
D.slide('The hirer pays after 14 days, unless they report a theft in time. And won’t make a fuss.', svg('From above, somebody stands on a line and holds up a page: the passage. To the right two footprints are painted on the floor and nobody stands there.', fall, wall(104, 930, y), body, stand_here(1180, y - 44, 3.6)) + f'''
<blockquote style="{box}">“An umbrella may come back within 14&nbsp;days. After that we charge the hirer 24&nbsp;crowns, once. Whoever reports a theft within 3&nbsp;days pays nothing.”<cite>hire-terms.pdf, § 6</cite></blockquote>
<p class="who" style="left:634px;top:{y-142}px"><b>Odile Marrow</b>, who wrote<br>the terms, stands behind this.</p>
<h2 class="claim" style="left:104px">The hirer pays<br>after 14 days, unless<br>they report a theft in time.</h2>
<p class="who" style="left:1290px;top:{y-142}px"><b class="wrong">Nobody</b> stands behind this.<br>Ask Tam Fennick at the counter.</p>
<h2 class="claim unbacked" style="left:1130px">And won’t make<br>a fuss.</h2>''', 'answer',
    'The first sentence is Odile’s rule, with its exception. The second is something we like to say. Nobody has ever checked it.')

# ---- 3  compare: two people hold up two pages; neither is cyan, for neither has won
foot = hands('holds', 978, 106)
a, abody, abox = held('holds', 236, 978, 106, 104, 860, 176, side=36, foot=foot)
b, bbody, bbox = held('lifts', 1088, 978, 106, 956, 1712, 176, side=36, foot=foot)
D.slide('On day 15 our own pages disagree', svg('Two people each hold up a page. Both look alike: each has somebody behind it.', a, b, wall(104, 860, 978), wall(956, 1712, 978), abody, bbody) + f'''
{head('On day 15 our own pages disagree')}
<blockquote style="{abox}">“On day 15 an umbrella counts as lost, wherever it is. We charge 24&nbsp;crowns to the card it was hired with and write to the hirer the same evening. If it comes back later, we keep the charge: by then another umbrella has been bought to take its place.”<cite>hire-terms.pdf, § 7</cite></blockquote>
<blockquote style="{bbox}">“Never charge anybody before day&nbsp;30. Most late umbrellas are in a hallway, not in a river, and come back with the next rain. Ring the hirer on day 15 and again on day 22, be friendly, and write down what they say. Only after that does the 24&#8209;crown charge apply.”<cite>counter-guide.docx, p. 9</cite></blockquote>
<div class="says" style="left:420px"><h3>Charge 24 crowns.</h3><p><b>Odile Marrow</b> wrote the terms.<br>That’s what we promise.</p></div>
<div class="says" style="left:1272px"><h3>Ring and ask.</h3><p><b>Tam Fennick</b> runs the counter.<br>That’s what we do.</p></div>''', 'compare',
    'Read both. Odile would charge on day 15, Tam would ring. Both mean it, and both have a name under them.')

# ---- 4  eight figures
data = [('Central', 61), ('Airport', 48), ('Old Town', 37), ('University', 33), ('Museum', 26), ('Castle Hill', 22), ('Lakeside', 15), ('Harbour', -19)]
zero, wide, x0 = 796, 100, 118
floor, labels, unit, step = chart(data, zero, 726, cyan='Central', x1=1730)
cuts = ''.join(f'<path class="cut" d="M{f1(x0 + 19*n*unit*TAN - 2)} {f1(zero - 19*n*unit)}h{wide + 4}"/>' for n in (1, 2, 3))
part = ''.join(f'<p class="part" style="left:{f1(x0 + 19*(n+.5)*unit*TAN)}px;top:{f1(zero - 19*(n+.5)*unit - 22)}px;width:{wide}px">19</p>' for n in range(3))
D.slide('Central covers Harbour’s loss three times over', svg('Eight stations from above. Each bar is as long as what the station earned, in thousand crowns. Central, 61, holds Harbour’s loss of 19 three times. Harbour’s loss is painted below the line.', floor, cuts) + f'''
<h2>Central covers Harbour’s loss three times over</h2>
<p class="unit">Hire fees less lost umbrellas, last year, in thousand crowns</p>
{part}{labels}''', 'chart',
    'Harbour lost 19 thousand crowns. Central earned 61, which is 19 three times, and 4 left over.')

# ---- 5  the table
rows = [('What if the wind breaks it?', 412, 'No charge', '', 'Nobody'),
        ('Can I return it somewhere else?', 386, 'At any station', 'hire-terms.pdf, § 2', 'Odile Marrow'),
        ('What does a day cost?', 301, '3 crowns', 'prices.xlsx, row 4', 'Bram Tully'),
        ('What if I never bring it back?', 174, '24 crowns, once', 'hire-terms.pdf, § 6', 'Odile Marrow'),
        ('And if it was stolen?', 96, 'Free, if told in time', 'hire-terms.pdf, § 6', 'Odile Marrow'),
        ('Do you have children’s sizes?', 58, 'At Central and Airport', 'stock.xlsx, row 19', 'Ines Vall'),
        ('Money back if it stays dry?', 41, 'Of course', '', 'Nobody')]
ty, rh, hh, tl, tr = 222, 104, 64, 104, 1790; art = lines = body = ''
for i, (q, n, says, w, p) in enumerate(rows):
    y = ty + hh + rh * (i + 1); gone = p == 'Nobody'
    if gone: lines += stand_here(tr - 46, y - rh / 2 + 1, 1.9)
    else: art += f'{slab(tl, tr, y, rh, "band")}'
    lines += wall(tl, tr, y)
    body += f'<tr{" class=gone" if gone else ""}><th scope="row">{q}</th><td class="n">{n}</td><td class="say">{says}</td><td{" class=ref" if w else ""}>{w or "Nowhere"}</td><td>{p}</td></tr>'
D.slide('Nobody stands behind our most frequent answer', svg('Rows somebody stands behind lie in a band; the two rows nobody stands behind lie bare, with footprints painted at the end.', art, lines) + f'''
{head('Nobody stands behind our most frequent answer')}
<table style="left:{tl}px;top:{ty}px;width:{tr-tl}px"><colgroup><col style="width:500px"><col style="width:142px"><col style="width:350px"><col style="width:360px"><col></colgroup>
<thead><tr><th>Customers ask</th><th class="n">In May</th><th>We say</th><th>Written in</th><th>Who stands behind it</th></tr></thead>
<tbody>{body}</tbody></table>''', 'table',
    'The wind question came 412 times in May, more often than any other. We answer it every day, and it is written nowhere.')

# ---- 6  one page on its way through five people; its length is time, and where nobody holds it the floor stays bare
day, x0, y, s, top = 76, 104, 880, 138, 262; foot = hands('holds', y, s); lean = (foot - top) * TAN
floor, W = way([(3, 1), (3, 1), (8, 0), (3, 1)], x0, day, foot, top, stop=True)
P = [person(n, x, y, s, i < 3, side=4 if i < 3 else 18, top=foot - 1 if i < 3 else None) for i, (n, x) in enumerate([('lifts', 173), ('signs', 407), ('rings', 1240), ('answers', 1490), ('hips', 1694)])]
days = ''.join(f'<p class="day" style="left:{f1(x0 + lean + day*i)}px;top:{top - 38}px">{i + 1}</p>' for i in range(17))
note = lambda n, weight, t: f'<p class="note" style="left:{f1(W[n][0] + lean + 14)}px;top:{top + 22}px;width:{3*day - 20}px;font-weight:{weight}">{t}</p>'
step5 = lambda x, w, name, t: f'<p class="step" style="left:{f1(x)}px;width:{w}px"><b>{name}</b> {t}</p>'
D.slide('Our wind answer got better twice, then it stopped', svg('One page on its way through June. Two people hold it for three days each, and it gets better. For eight days nobody holds it and the floor is bare. A third person holds it for three days, then an orange line stops it. The fourth raises a hand to ask, the fifth has nothing to hold.', ''.join(p[0] for p in P), floor, wall(W[0][0], W[1][1], y), wall(*W[3][:2], y), ''.join(p[1] for p in P)) + f'''
{head('Our wind answer got better twice, then it stopped')}
<p class="unit">One page on its way to the sign at the counter, 1 to 17 June</p>
{days}
{note(0, 300, 'No charge<br>if the wind<br>breaks it.')}{note(1, 500, 'No charge<br>for the<br>first one<br>it breaks.')}{note(3, 500, 'The first<br>is free, the<br>next costs<br>6&nbsp;crowns.')}
<p class="wait" style="left:{f1(W[2][2] - 260)}px;top:{top + 44}px"><b>Eight days</b>Nobody asks what a repair costs.</p>
{step5(W[0][0], 220, 'Tam Fennick', 'writes down what we say.')}{step5(W[1][0], 220, 'Ines Vall', 'limits it to the first one.')}{step5(W[3][0], 215, 'Bram Tully', 'asks, and adds the price.')}{step5(W[3][1] + 10, 254, 'Odile Marrow', 'asks: “Who says it was the wind?”')}{step5(1664, 170, 'Pia Lund', 'has no sign to print.')}''', 'path',
    'Tam wrote it down in three days, Ines made it fair in three more. Then it lay for eight days. Bram added the price. And Odile asked the question none of us could answer.')

# ---- 7  one enormous thing, drawn upright in centimetres; the kit lays its shadow down
rim, k = 498, 1050; h = 150    # the rim is 150 cm up, so the feet are far below the slide
v = lambda *p: ' '.join(f'{x:g} {y - h:g}' for x, y in zip(p[::2], p[1::2]))    # heights measured down from the rim
umbrella = f'M{v(-88,0)}C{v(-84,-38, -47,-61, -1.6,-64)}V{-h-72}H1.6V{-h-64}C{v(47,-61, 84,-38, 88,0)}Q{v(75,-7, 62,0)}Q{v(32,-10, 1.2,0)}V0H-1.2V{-h}Q{v(-32,-10, -62,0)}Q{v(-75,-7, -88,0)}Z'
u = lambda *p: v(*[c - 48 if i % 2 == 0 else c + 9.5 for i, c in enumerate(p)])    # somebody in profile, left of the shaft, their head clear of the rim
body = f'M{u(24.4,-2.4)}C{u(25.2,-.6, 25.4,1.8, 24.7,4)}C{u(25.4,5.6, 27.4,7.4, 28.2,8.8)}C{u(28.3,9.7, 27,10, 25.9,10.1)}C{u(26,10.8, 26.9,11.2, 26.7,11.9)}C{u(26.6,12.3, 26,12.4, 25.6,12.5)}C{u(26.1,12.8, 26.6,13.2, 26.3,13.9)}C{u(26,14.5, 25.2,14.4, 25.3,15.1)}C{u(25.5,16, 26.2,16.4, 25.8,17.6)}C{u(25.2,19.2, 22.6,19.3, 18.6,18.9)}C{u(18,20.4, 18.4,22, 20,23)}C{u(26,25, 30,30, 31,40)}L{u(-9,40)}C{u(-8,29, -2,24.5, 6,22.4)}C{u(9.4,21, 9.4,15.6, 7.6,12)}C{u(4.6,7, 4.2,1, 7.4,-3)}C{u(10.6,-6.8, 21.6,-7.4, 24.4,-2.4)}Z M{u(8,4.4)}C{u(3.6,5.6, -.6,2.8, .4,-1.4)}C{u(1.4,-5.6, 7.4,-5.4, 9,-2)}Z'
feet = rim + h * 1.5 * k / 100; x = 880 - h * 1.5 * k / 100 * TAN
D.slide('Somewhere it’s keeping somebody dry.', svg('One enormous umbrella, larger than the slide, and somebody walking under it.', cutout(umbrella + body, x, feet, k, True), bleed=True) + '''
<h2 class="unbacked">Somewhere it’s<br>keeping somebody dry.</h2>''', 'image',
    'Let this one stand for a moment. Nobody can prove it, so it is thin. It is still why we do this.')

# ---- 8  the ask: Odile's question is a duty nobody has, so it is thin; somebody named is asked
D.slide('Who says it was the wind? Tam, will you stand here?', svg('Two orange footprints painted on an empty floor.', stand_here(330, 790, 12)) + '''
<p class="unbacked huge">Who says it was the wind?</p>
<h2>Tam, will you stand here?</h2>
<p class="who">Broken umbrellas come to your counter first.<br>If you judge them, Pia can print the sign:<br>the first is free, the next costs 6&nbsp;crowns.</p>''', 'ask',
    'This is all that is missing. Odile needs somebody who looks at the umbrella and decides. Tam, you see it first. Will you?')

D.write(HERE.parent / 'deck.html')
