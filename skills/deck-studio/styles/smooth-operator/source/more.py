"""Slides the umbrella deck doesn't have, for an invented bank, hospital and school. python3 more.py writes ../more.html;
more.jpg shows them. Look, take what you need, delete more.html."""
from kit import *
D = Deck('More')

# a title of 101 characters
D.opening('What has to be true before Candlewick Savings may call a loan good, and who signs for it when it isn’t', 'Candlewick Savings, credit meeting', rank(478, 158, ('waits', 1012), ('answers', 976, 1), ('stick', 1030), ('case', 984), ('dog', 1022)), 158)

def figures(title, unit, label, data, **how):
    floor, labels, *_ = chart(data, **how); D.slide(title, svg(label, floor) + f'{head(title)}<p class="unit">{unit}</p>{labels}', 'plain')
figures('Two branches lend more than the rule allows', 'Lent for every crown held in savings, end of June', 'Eight branches and a line at 0.90. Wick Lane and Beacon cross it.',
    [('Tallow St', .71), ('Wick Lane', .96), ('Mill Gate', .83), ('Quay', .64), ('Beacon', 1.08), ('Orchard', .78), ('Station', .87), ('Hilltop', .59)], tall=520, target=('under', .9), says='Stay under 0.90')
figures('Ward 3 gives the first dose late more often than any other ward, and it is the only one without a night pharmacist', 'First doses given within 4 hours, out of 100, in May', 'Five wards and a line at 90. Ward 3 misses it by 29.',
    [('Ward 1', 92), ('Ward 2', 88), ('Ward 3', 61), ('Ward 4', 95), ('Ward 5', 74)], tall=480, target=('reach', 90), says='90 in 100')
figures('Every branch lost money in June, Beacon the most', 'Loss in thousand crowns', 'Six branches; each bar is a loss. Beacon’s, 44, is the longest.',
    [('Tallow St', 12), ('Wick Lane', 31), ('Mill Gate', 8), ('Quay', 19), ('Beacon', 44), ('Orchard', 5)], bad='Beacon')
figures('Year 5 reads far better than a year ago', 'Pupils out of 100 who read at their age: last year, this year', 'Six school years, last year pale behind this year. Year 5 went from 69 to 88.',
    [('Year 1', 71, 78), ('Year 2', 64, 80), ('Year 3', 82, 79), ('Year 4', 58, 66), ('Year 5', 69, 88), ('Year 6', 75, 77)], cyan='Year 5')

# a screenshot, straight and whole, and whoever keeps it
foot, top = 900, 176; x1, shot = picture('source/rooms.jpg', 'The school’s room plan for Thursday: at 9:00 both Class 3 and Class 5 have Room 9.', 'rooms.xlsx, week 12', 104, foot, top, 16/9)
fall, body = person('waits', x1 + 170, foot, 158)
D.slide('At nine on Thursday, Room 9 is booked twice', svg('A page with a screenshot in it; its keeper stands beside it.', page(104, x1, foot, top), fall, wall(104, 1816, foot), body) + f'''
{head('At nine on Thursday, Room 9 is booked twice')}{shot}
<p class="who" style="right:104px;top:944px;text-align:right"><b>Otto Penhale</b> keeps the plan.</p>''', 'plain')

# a share: people where there are people, footprints where there is nobody
y, s = 820, 150; places = ['hips', 'waits', 'phone', 'case', None, 'boxes', 'stick', 'stops']; X = [210 + i*208 for i in range(8)]
P = [person(n, x, y, s) for n, x in zip(places, X) if n]
D.slide('One counter in eight has nobody behind it at noon', svg('Eight places on a line. Seven people stand there; at the fifth there are only footprints.', ''.join(p[0] for p in P), wall(104, X[4] - 70, y), wall(X[4] + 70, 1816, y), ''.join(p[1] for p in P), stand_here(X[4], y - 4, 3.6)) + f'''
{head('One counter in eight has nobody behind it at noon')}<p class="unit">Candlewick Savings, Mill Gate branch, every weekday in June</p>
<p class="who" style="left:{X[4]-90}px;top:890px"><b class="wrong">Counter 5</b><br>Hal Birdwhistle has lunch.</p>''', 'plain')

# an object that isn't in the kit: drawn upright from the front in centimetres, laid down by cutout()
stand = 'M-24 0H24V-5H1.5V-150H9V-153H11V-160C5 -160 4 -163 4 -168V-186C4 -190 8 -191 12 -191H22C26 -191 30 -190 30 -186V-168C30 -163 29 -160 23 -160H13V-153H9V-150H1.5V-196H16V-191H18V-199H-1.5V-5H-24Z'
f, b = person('chair', 760, 900, 220, True)
D.slide('Who may move the drip?', svg('Somebody in a wheelchair beside a drip stand.', cutout(stand, 1180, 900, 220, door=(-80, 100, 700)), f, wall(560, 1420, 900), b, '<g class="body" transform="translate(1180 900) scale(2.2)"><path d="M-24-2.5H24V2.5H-24Z"/><path d="M-2.5-24H2.5V24H-2.5Z"/></g>') + head('Who may move the drip?'), 'plain')

# everybody in the kit
for half in (sorted(C)[:10], sorted(C)[10:]):
    x, who, names = 60, [], ''
    for n in half: l, r = reach(n, 112, 10); x += -l; who.append((n, x, 760)); names += f'<p style="left:{x-90:.0f}px;top:840px;width:180px;text-align:center;font-size:28px">{n}</p>'; x += r + 6
    D.slide('The cast', svg('The figures by name.', crowd(who, 112), bleed=True) + head('Ask for them by name') + names, 'plain')
D.write(HERE.parent / 'more.html')
