"""Nightstall: every letter starts as a block of paper; the knife takes away as little as it can.

Writes the four Nightstall fonts into ../fonts. Small is the cut for 100 px and under: wider openings, looser fit, a steadier hand. SIL Open Font License 1.1.

    uv run --with fonttools --with shapely python3 fonts.py"""
import math, random, sys
from shapely.geometry import Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely import affinity
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

H = 800
R = .20   # default soft corner, as a share of the height

def corner(prev, p, nxt, r):
    """Replace a corner by three uneven knife facets."""
    def toward(a, b, d):
        L = math.dist(a, b); t = min(d / L, .5); return (a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t)
    a, b = toward(p, prev, r), toward(p, nxt, r)
    out = [a]
    for t in (.36, .70):
        x = (1-t)**2*a[0]+2*t*(1-t)*p[0]+t*t*b[0]; y = (1-t)**2*a[1]+2*t*(1-t)*p[1]+t*t*b[1]
        out.append((x, y))
    return out+[b]

def shape(pts, W):
    P = [(p[0]*W, p[1]*H) for p in pts]; out = []
    for i, p in enumerate(pts):
        if len(p) > 2: out += corner(P[i-1], P[i], P[(i+1) % len(P)], p[2]*H)
        else: out.append(P[i])
    return Polygon(out).buffer(0)

# --- cuts that keep their gap whatever the letter's width -------------------
class Cut:
    def __init__(s, W, gap): s.W, s.g = W, gap
    def fromR(s, y, x, open=1.75, tilt=0):     # wedge from the right edge to x (share of W)
        g = s.g; Y = y*H; return Polygon([(s.W+30, Y-g*open/2+tilt), (s.W+30, Y+g*open/2+tilt), (x*s.W, Y+g*.42), (x*s.W-6, Y-g*.42)])
    def fromL(s, y, x, open=1.75, tilt=0):
        g = s.g; Y = y*H; return Polygon([(-30, Y-g*open/2+tilt), (-30, Y+g*open/2+tilt), (x*s.W+6, Y+g*.42), (x*s.W, Y-g*.42)])
    def fromT(s, x, y, open=1.7, lean=0):
        g = s.g; X = x*s.W; return Polygon([(X-g*open/2+lean, H+30), (X+g*open/2+lean, H+30), (X+g*.40, y*H), (X-g*.40, y*H+8)])
    def fromB(s, x, y, open=1.7, lean=0):
        g = s.g; X = x*s.W; return Polygon([(X-g*open/2+lean, -30), (X+g*open/2+lean, -30), (X+g*.40, y*H+8), (X-g*.40, y*H)])
    def eye(s, x, y0, y1, w=1.15):             # upright almond
        g = s.g*w; X = x*s.W; m = (y0*.45+y1*.55)
        return Polygon([(X-4, y0*H), (X+g*.5, (y0+(m-y0)*.55)*H), (X+g*.52, m*H), (X+6, y1*H), (X-g*.46, (m+(y1-m)*.3)*H), (X-g*.5, (y0+(m-y0)*.8)*H)])
    def slot(s, x0, x1, y, h=1.0):             # lying almond, blunt on the stem side
        g = s.g*h; a, b, Y = x0*s.W, x1*s.W, y*H
        return Polygon([(a, Y-g*.46), (a+4, Y+g*.46), (b-(b-a)*.28, Y+g*.5), (b, Y+g*.05), (b-(b-a)*.25, Y-g*.48)])

def poly(W, *pts): return Polygon([(x*W, y*H) for x, y in pts])

BLOCK = [(0,0),(0,1),(1,1),(1,0)]
def G(ch, k, gap):
    """k: width factor. returns (advance width, shapely geometry)"""
    base = {'A':610,'B':560,'C':560,'D':575,'E':500,'F':480,'G':585,'H':580,'I':250,'J':440,'K':590,'L':460,'M':760,'N':610,
            'O':600,'P':540,'Q':600,'R':575,'S':540,'T':540,'U':575,'V':600,'W':840,'X':600,'Y':590,'Z':530,
            '0':560,'1':340,'2':530,'3':530,'4':560,'5':530,'6':545,'7':510,'8':550,'9':545,
            '?':500,'!':240,'&':640,'€':590,'£':550,'$':540,'%':760,'+':460,'=':440,'#':620,'@':720,'×':440,'→':640,'Ø':600,'Æ':830,'ß':600,'Þ':540,'Ð':600,'Œ':850}
    narrow = 'I1!'
    kk = k if ch not in narrow else 1+(k-1)*.75
    W = base[ch]*kk; c = Cut(W, gap); P = lambda *p: poly(W, *p); S = lambda pts: shape(pts, W); r = R
    B = S(BLOCK)
    if ch == 'A': g = S([(0,0),(.20,1),(.78,1),(1,0)]) - P((.36,-.04),(.63,-.04),(.505,.22)) - P((.405,.37),(.60,.37),(.505,.70))
    elif ch == 'B': g = S([(0,0),(0,1),(1,1,.17),(1,.545,.10),(.90,.525),(1,.50,.10),(1,0,.19)]) - P((1.05,.56),(1.05,.49),(.86,.525)) - c.slot(.36,.68,.735) - c.slot(.36,.70,.285)
    elif ch == 'C': g = S([(0,0,r),(0,1,r),(1,1,r),(1,0,r)]) - c.fromR(.51,.40,2.5)
    elif ch == 'D': g = S([(0,0),(0,1),(1,1,.30),(1,0,.30)]) - c.eye(.49,.24,.77)
    elif ch == 'E': g = B - c.fromR(.67,.42) - c.fromR(.335,.42)
    elif ch == 'F': g = B - c.fromR(.665,.50) - P((.52,-.05),(1.05,-.05),(1.05,.37),(.52,.345))
    elif ch == 'G': g = S([(0,0,r),(0,1,r),(1,1,r),(1,0,.10)]) - c.fromR(.62,.40,1.9) - Polygon([(.40*W-2,.30*H),(.40*W+gap*.8,.27*H),(.40*W+gap*.95,.62*H),(.40*W-4,.65*H)])
    elif ch == 'H': g = B - c.fromT(.505,.625) - c.fromB(.495,.40)
    elif ch == 'I': g = B
    elif ch == 'J': g = S([(0,0,.18),(0,1),(1,1),(1,0,.24)]) - P((-.05,1.05),(.44,1.05),(.44,.40),(-.05,.46))
    elif ch == 'K': g = B - P((1.05,.19),(1.05,.85),(.665,.515)) - c.fromT(.50,.60,2.4,18) - c.fromB(.50,.42,2.4,18)
    elif ch == 'L': g = B - P((.50,1.05),(1.05,1.05),(1.05,.335),(.50,.305))
    elif ch == 'M': g = B - P((.365,1.05),(.635,1.05),(.505,.52)) - c.fromB(.31,.56,1.5,-6) - c.fromB(.69,.56,1.5,6)
    elif ch == 'N': g = B - P((.44,1.05),(.64,1.05),(.635,.43)) - P((.36,-.05),(.56,-.05),(.365,.57))
    elif ch == 'O': g = S([(0,0,.26),(0,1,.24),(1,1,.26),(1,0,.24)]) - c.eye(.50,.25,.76,1.25)
    elif ch == 'Ø': g = S([(0,0,.26),(0,1,.24),(1,1,.26),(1,0,.24)]) - c.eye(.50,.25,.76,1.25) - P((.02,-.05),(.12,-.05),(.44,.40),(.38,.40)) - P((.98,1.05),(.88,1.05),(.56,.6),(.62,.6))
    elif ch == 'P': g = S([(0,0),(0,1),(1,1,.2),(1,.30,.2),(.52,.315),(.52,0)]) - c.slot(.40,.72,.665)
    elif ch == 'Q': g = (S([(0,0,.26),(0,1,.24),(1,1,.26),(1,0,.24)]) - c.eye(.50,.30,.76,1.25) - P((.50,-.05),(.60,-.05),(.70,.24))).union(P((.63,.10),(.80,.20),(1.06,-.13),(.78,-.15)))
    elif ch == 'R': g = S([(0,0),(0,1),(1,1,.18),(1,.47,.10),(.90,.445),(1,.40,.05),(1,0)]) - P((1.05,.49),(1.05,.39),(.86,.445)) - c.slot(.38,.70,.71) - c.fromB(.50,.31,2.0,10)
    elif ch == 'S': g = S([(0,0,.17),(0,1,r),(1,1,.17),(1,0,r)]) - c.fromR(.665,.40,1.8,-14) - c.fromL(.335,.60,1.8,14)
    elif ch == 'T': g = B - P((-.05,-.05),(.27,-.05),(.27,.655),(-.05,.62)) - P((.73,-.05),(1.05,-.05),(1.05,.635),(.73,.665))
    elif ch == 'U': g = S([(0,0,.22),(0,1),(1,1),(1,0,.24)]) - c.fromT(.50,.33,1.9)
    elif ch == 'V': g = S([(0,1),(1,1),(.68,0),(.32,0)]) - P((.385,1.05),(.62,1.05),(.505,.40))
    elif ch == 'W': g = S([(0,1),(1,1),(.86,0),(.585,0),(.50,.36),(.415,0),(.14,0)]) - P((.275,1.05),(.385,1.05),(.325,.42)) - P((.615,1.05),(.725,1.05),(.675,.42))
    elif ch == 'X': g = B - P((.345,1.05),(.655,1.05),(.50,.70)) - P((.335,-.05),(.665,-.05),(.50,.315)) - P((-.05,.19),(-.05,.83),(.235,.51)) - P((1.05,.19),(1.05,.83),(.765,.51))
    elif ch == 'Y': g = B - P((.375,1.05),(.625,1.05),(.50,.60)) - P((-.05,-.05),(.27,-.05),(.27,.33),(-.05,.70)) - P((.73,-.05),(1.05,-.05),(1.05,.70),(.73,.33))
    elif ch == 'Z': g = B - P((-.05,.70),(.46,.685),(-.05,.265)) - P((1.05,.30),(.54,.315),(1.05,.735))
    elif ch == '0': g = S([(0,0,.24),(0,1,.24),(1,1,.24),(1,0,.24)]) - c.eye(.50,.20,.80,1.1)
    elif ch == '1': g = S([(.26,0),(.26,.60),(0,.54),(0,.80),(.42,1),(1,1),(1,0)])
    elif ch == '2': g = S([(0,0),(0,1,.18),(1,1,.22),(1,0)]) - c.fromL(.655,.58,2.0,-6) - P((1.05,.255),(1.05,.52),(.86,.42),(.44,.325),(.44,.27))
    elif ch == '3': g = S([(0,0,.16),(0,1,.14),(1,1,.18),(1,.545,.08),(.90,.52),(1,.50,.08),(1,0,.20)]) - P((1.05,.56),(1.05,.48),(.86,.52)) - c.fromL(.69,.58,1.6,8) - c.fromL(.33,.60,1.6,-8) - P((-.05,.70),(-.05,.32),(.28,.40),(.28,.62))
    elif ch == '4': g = S([(0,.24),(0,.62),(.22,1),(.92,1),(.92,.52),(1,.52),(1,.24),(.92,.24),(.92,0),(.46,0),(.46,.24)]) - Polygon([(.46*W-gap*.2,1.05*H),(.46*W+gap*.9,1.05*H),(.46*W+gap*.5,.50*H),(.46*W-gap*.55,.50*H)])
    elif ch == '5': g = S([(0,0,.16),(0,1),(1,1),(1,.64),(1,0,.24)]) - c.fromR(.715,.42,1.5,6) - c.fromL(.33,.60,1.8,8) - P((1.05,.70),(1.05,.52),(.86,.64),(.86,.69))
    elif ch == '6': g = S([(0,0,.24),(0,1,.24),(1,1,.16),(1,0,.24)]) - c.fromR(.69,.42,1.7,-6) - c.slot(.40,.68,.335,1.05)
    elif ch == '7': g = B - P((-.05,-.05),(.17,-.05),(.52,.655),(-.05,.63)) - P((.66,-.05),(1.05,-.05),(1.05,.66))
    elif ch == '8': g = S([(0,0,.22),(0,1,.18),(1,1,.18),(1,0,.22)]) - P((-.05,.62),(-.05,.44),(.12,.53)) - P((1.05,.62),(1.05,.44),(.88,.53)) - c.slot(.34,.68,.74) - c.slot(.33,.69,.30)
    elif ch == '9':
        W2 = W; g6 = S([(0,0,.24),(0,1,.24),(1,1,.16),(1,0,.24)]) - c.fromR(.69,.42,1.7,-6) - c.slot(.40,.68,.335,1.05); g = affinity.rotate(g6, 180, origin=(W/2, H/2))
    elif ch == '?': g = (S([(0,.40),(0,1,.18),(1,1,.22),(1,.36,.20),(.70,.33),(.70,.25),(.30,.25),(.30,.40)]) - c.fromL(.66,.52,2.0,-4) - P((-.05,.35),(-.05,.60),(.30,.55),(.30,.35))).union(P((.29,0),(.29,.185),(.71,.19),(.70,0)))
    elif ch == '!': g = S([(0,1),(1,1),(.80,.27),(.20,.27)]).union(P((.14,0),(.14,.20),(.86,.205),(.85,0)))
    elif ch == '&': g = S([(0,0,.18),(0,.48,.10),(.09,.55),(.07,1,.17),(.80,1,.17),(.80,.62,.10),(.70,.535),(.78,.44),(.80,.56),(1.02,.56),(.96,.26),(1.05,0),(.76,0),(.70,.09),(.62,0)]) - c.slot(.31,.58,.765) - Polygon([(.29*W,.27*H-gap*.5),(.29*W,.27*H+gap*.6),(.46*W,.27*H+gap*.75),(.60*W,.27*H-gap*.4)])
    elif ch == '€': g = S([(.10,0,r),(.10,1,r),(1,1,r),(1,0,r)]).union(P((0,.55),(0,.66),(.5,.67),(.5,.55))).union(P((0,.34),(0,.45),(.5,.45),(.5,.34))) - c.fromR(.51,.44,3.4) - P((.36,.48),(.36,.525),(1.05,.56),(1.05,.45)) - P((-.05,.455),(-.05,.545),(.36,.53),(.36,.475))
    elif ch == '£': g = S([(0,0),(0,.20),(.12,.26),(.12,1,.22),(1,1,.2),(1,.66),(.58,.66),(.58,.26),(1,.29),(1,0)]) - c.fromR(.70,.54,1.4) - P((-.05,.36),(-.05,.27),(.12,.30),(.12,.36))
    elif ch == '$': g = (S([(0,.04,.17),(0,.96,r),(1,.96,.17),(1,.04,r)]) - c.fromR(.655,.40,1.7,-14) - c.fromL(.345,.60,1.7,14)).union(P((.40,-.10),(.40,1.10),(.62,1.10),(.62,-.10)))
    elif ch == '%': g = (shape([(0,.50,.13),(0,1,.13),(.42,1,.13),(.42,.50,.13)],W)-P((.20,.62),(.25,.75),(.215,.88),(.165,.75))).union(shape([(.58,0,.13),(.58,.50,.13),(1,.50,.13),(1,0,.13)],W)-P((.78,.12),(.83,.25),(.795,.38),(.745,.25))).union(P((.17,0),(.31,0),(.83,1),(.69,1))-P((.40,.50),(.45,.50),(.45,.2),(.40,.2))-P((.55,.50),(.60,.50),(.60,.8),(.55,.8)))
    elif ch == '+': g = P((.33,.14),(.33,.80),(.67,.80),(.67,.14)).union(P((0,.32),(0,.62),(1,.62),(1,.32)))
    elif ch == '×': g = affinity.rotate(P((.35,.12),(.35,.82),(.65,.82),(.65,.12)).union(P((-.04,.33),(-.04,.61),(1.04,.61),(1.04,.33))),45)
    elif ch == '=': g = P((0,.52),(0,.74),(1,.75),(1,.53)).union(P((0,.20),(0,.42),(1,.41),(1,.19)))
    elif ch == '#': g = P((.18,0),(.24,1),(.44,1),(.38,0)).union(P((.56,0),(.62,1),(.82,1),(.76,0))).union(P((0,.56),(0,.78),(1,.79),(1,.57))).union(P((0,.20),(0,.42),(1,.43),(1,.21)))
    elif ch == '@': g = S([(0,0,.26),(0,1,.26),(1,1,.26),(1,.14),(.80,.14)]) if False else S([(0,0,.26),(0,1,.26),(1,1,.26),(1,.20,.1)]) - c.eye(.52,.36,.66,1.2) - P((1.05,.10),(1.05,.20),(.34,.21),(.34,.17)) - P((.70,.17),(.76,.17),(.76,.62),(.70,.62))
    elif ch == '→': g = P((0,.32),(0,.62),(.52,.62),(.50,.86),(1,.47),(.50,.08),(.52,.32))
    elif ch == 'Æ': g = S([(0,0),(.26,1),(1,1),(1,0)]) - P((.24,-.04),(.46,-.04),(.44,.22),(.36,.22)) - P((.34,.38),(.46,.38),(.46,.72)) - c.fromR(.67,.68) - c.fromR(.335,.68)
    elif ch == 'Œ': g = S([(0,0,.26),(0,1,.24),(1,1),(1,0)]) - c.eye(.32,.25,.76,1.25) - c.fromR(.67,.68) - c.fromR(.335,.68)
    elif ch == 'ß': g = S([(0,0),(0,1,.22),(.90,1,.18),(.90,.60,.08),(1,.50,.08),(1,0,.19)]) - c.fromB(.40,.76,1.0) - c.fromR(.55,.62,.9) - c.slot(.42,.72,.30,.8)
    elif ch == 'Þ': g = S([(0,0),(0,1),(.52,1),(.52,.86),(1,.86,.18),(1,.16,.18),(.52,.16),(.52,0)]) - c.slot(.40,.72,.51)
    elif ch == 'Ð': g = S([(.08,0),(.08,1),(1,1,.30),(1,0,.30)]).union(P((0,.42),(0,.60),(.3,.60),(.3,.42))) - c.eye(.55,.24,.40) - c.eye(.55,.62,.77) - P((.46,.40),(.46,.43),(.66,.43),(.66,.40))
    return W, g

SMALL = {  # drawn directly, not stretched
 '.':(190,[[(0,0),(4,186),(186,190),(182,2)]]), ',':(200,[[(6,0),(10,186),(196,190),(190,0),(60,-150),(20,-120),(60,0)]]),
 ':':(190,[[(0,60),(4,246),(186,250),(182,62)],[(2,430),(0,616),(188,612),(186,432)]]),
 ';':(200,[[(6,60),(10,246),(196,250),(190,60),(60,-90),(20,-60),(60,60)],[(6,430),(4,616),(192,612),(190,432)]]),
 '’':(200,[[(6,610),(10,800),(196,800),(190,610),(70,460),(24,486),(66,610)]]), '‘':(200,[[(194,650),(190,460),(4,460),(10,650),(130,800),(176,774),(134,650)]]),
 '”':(430,[[(6,610),(10,800),(196,800),(190,610),(70,460),(24,486),(66,610)],[(236,610),(240,800),(426,800),(420,610),(300,460),(254,486),(296,610)]]),
 '“':(430,[[(194,650),(190,460),(4,460),(10,650),(130,800),(176,774),(134,650)],[(424,650),(420,460),(234,460),(240,650),(360,800),(406,774),(364,650)]]),
 "'":(150,[[(0,800),(150,800),(122,480),(30,480)]]), '"':(350,[[(0,800),(150,800),(122,480),(30,480)],[(200,800),(350,800),(322,480),(230,480)]]),
 '-':(280,[[(0,290),(4,500),(280,494),(276,286)]]), '−':(420,[[(20,290),(24,500),(400,494),(396,286)]]), '–':(430,[[(0,290),(4,500),(430,494),(426,286)]]), '—':(700,[[(0,290),(4,500),(700,494),(696,286)]]),
 '/':(420,[[(0,-40),(230,840),(420,840),(190,-40)]]), '(':(270,[[(90,840),(270,840),(180,640),(170,180),(270,-60),(90,-60),(0,180),(0,620)]]), ')':(270,[[(180,840),(0,840),(90,640),(100,180),(0,-60),(180,-60),(270,180),(270,620)]]),
 '·':(190,[[(0,300),(4,486),(186,490),(182,302)]]), '•':(230,[[(0,340),(60,510),(200,500),(230,350),(150,260),(50,270)]]), '°':(260,[[(0,640),(50,800),(210,790),(260,650),(190,540),(70,540)]]),
 '¿':None,'¡':None,'…':(660,[[(0,0),(4,186),(186,190),(182,2)],[(236,2),(234,190),(420,186),(418,0)],[(472,0),(470,186),(654,190),(656,2)]]),
}
ACC = {'grave':[[(-150,1010),(40,1010),(110,860),(-20,860)]], 'acute':[[(150,1010),(-40,1010),(-110,860),(20,860)]],
 'circ':[[(-190,860),(-70,1020),(80,1020),(190,860),(70,860),(4,930),(-66,860)]], 'caron':[[(-190,1020),(-70,860),(80,860),(190,1020),(70,1020),(4,950),(-66,1020)]],
 'dier':[[(-190,860),(-186,1010),(-36,1012),(-40,860)],[(40,860),(38,1012),(190,1008),(188,862)]], 'tilde':[[(-200,870),(-190,980),(-90,1015),(80,955),(190,1010),(200,910),(90,862),(-80,925)]],
 'ring':[[(-110,880),(-110,1000),(-50,1050),(60,1050),(112,990),(108,880),(50,840),(-60,840)]], 'dot':[[(-85,860),(-80,1015),(86,1012),(82,862)]], 'macron':[[(-180,870),(-178,990),(182,986),(180,868)]], 'breve':[[(-180,1010),(-80,1010),(0,950),(80,1010),(180,1010),(110,860),(-110,860)]],
 'cedil':[[(-40,20),(60,20),(40,-60),(120,-110),(80,-210),(-90,-210),(-90,-140),(-10,-130),(-60,-80)]], 'ogon':[[(40,20),(170,20),(110,-90),(190,-130),(180,-210),(30,-210),(-20,-110)]]}
COMP = {}
def comp(chars, acc):
    for c, b in chars: COMP[c] = (b, acc)
comp(['ÀA','ÈE','ÌI','ÒO','ÙU'],'grave'); comp(['ÁA','ÉE','ÍI','ÓO','ÚU','ÝY','ŃN','ŚS','ŹZ','ĆC'],'acute'); comp(['ÂA','ÊE','ÎI','ÔO','ÛU'],'circ')
comp(['ÄA','ËE','ÏI','ÖO','ÜU'],'dier'); comp(['ÃA','ÑN','ÕO'],'tilde'); comp(['ÅA','ŮU'],'ring'); comp(['ŠS','ŽZ','ČC','ŘR','ĚE','ŇN'],'caron'); comp(['ŻZ','İI','ĖE'],'dot')
comp(['ĀA','ĒE','ĪI','ŌO','ŪU'],'macron'); comp(['ĂA','ĞG'],'breve'); comp(['ÇC','ŞS'],'cedil'); comp(['ĄA','ĘE'],'ogon')

NAMES = {'.':'period',',':'comma',':':'colon',';':'semicolon','’':'quoteright','‘':'quoteleft','”':'quotedblright','“':'quotedblleft',"'":'quotesingle','"':'quotedbl','-':'hyphen','−':'minus','–':'endash','—':'emdash','/':'slash','(':'parenleft',')':'parenright','·':'periodcentered','•':'bullet','°':'degree','¿':'questiondown','¡':'exclamdown','…':'ellipsis',
 '?':'question','!':'exclam','&':'ampersand','€':'Euro','£':'sterling','$':'dollar','%':'percent','+':'plus','=':'equal','#':'numbersign','@':'at','×':'multiply','→':'arrowright'}
def nm(ch): return NAMES.get(ch) or (ch if ch.isascii() and ch.isalpha() else 'uni%04X' % ord(ch))

def knife(poly, rng, amt):
    """An uneven hand: every corner lands a little off, long cuts bow once."""
    def ring(co):
        co = list(co)[:-1]; out = []
        # drop near-duplicate points
        cc = [co[i] for i in range(len(co)) if math.dist(co[i], co[i-1]) > 7]
        n = len(cc)
        for i, p in enumerate(cc):
            q = cc[(i+1) % n]; L = math.dist(p, q)
            out.append((p[0]+rng.uniform(-amt, amt), p[1]+rng.uniform(-amt, amt)))
            if L > 330:
                t = rng.uniform(.35, .65); b = rng.uniform(-.8, 1.1)*amt; nx, ny = (q[1]-p[1])/L, -(q[0]-p[0])/L
                out.append((p[0]+(q[0]-p[0])*t+nx*b, p[1]+(q[1]-p[1])*t+ny*b))
        return out
    polys = list(poly.geoms) if isinstance(poly, MultiPolygon) else [poly]
    res = []
    for p in polys:
        if p.area < 500: continue
        res.append((ring(p.exterior.coords), [ring(i.coords) for i in p.interiors if Polygon(i).area > 300]))
    return res

def opened(geo, e):
    """Widen every opening by 2e and keep the letter's height and width, so it does not fill in when small."""
    a = geo.bounds; g = geo.buffer(-e, join_style=2, mitre_limit=3); b = g.bounds
    sx, sy = (a[2]-a[0])/(b[2]-b[0]), (a[3]-a[1])/(b[3]-b[1])
    return affinity.affine_transform(g, [sx, 0, 0, sy, a[0]-b[0]*sx, a[1]-b[1]*sy])

def build(name, k, gap, out, seed, side, ease=0, hand=6.5):
    order = ['.notdef', 'space']; glyphs = {}; metrics = {}; cmap = {32:'space', 0xA0:'space'}
    e = TTGlyphPen(None); glyphs['.notdef'] = e.glyph(); glyphs['space'] = TTGlyphPen(None).glyph()
    metrics['.notdef'] = (400, 0); metrics['space'] = (int(170+60*k)+3*ease, 0)
    sets = [[], [], []]
    chars = [c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?!&€£$%+=#@×→ØÆŒßÞÐ'] + list(SMALL) + list(COMP)
    for ch in chars:
        if ch in SMALL and SMALL[ch]:
            W, ps = SMALL[ch]; geo = unary_union([Polygon(p).buffer(0) for p in ps])
        elif ch in '¿¡':
            W, g0 = G({'¿':'?','¡':'!'}[ch], k, gap); geo = affinity.rotate(g0, 180, origin=(W/2, H/2))
        elif ch in COMP:
            b, a = COMP[ch]; W, geo = G(b, k, gap); cx = W*{'J':.7}.get(b, .5)
            geo = unary_union([geo]+[Polygon([(x+cx, y) for x, y in p]) for p in ACC[a]])
        else: W, geo = G(ch, k, 62 if ease and ch in '€%@' else gap)
        if ease and (ch.isalnum() or ch in '?&£$#'): geo = opened(geo, ease*(.45 if ch in 'KMWXR&' else 1))
        for v in range(3):
            rng = random.Random(f'{seed}{ch}{v}')
            g2 = geo
            if v and ch not in SMALL: g2 = affinity.rotate(geo, [0, .55, -.5][v]*rng.choice([1, .7]), origin=(W/2, H/2)); g2 = affinity.translate(g2, 0, [0, 7, -5][v])
            pen = TTGlyphPen(None)
            for ext, ints in knife(g2, rng, hand):
                for j, rg in enumerate([ext]+ints):
                    pts = [(round(x+side), round(y)) for x, y in rg]
                    area = sum(pts[i-1][0]*pts[i][1]-pts[i][0]*pts[i-1][1] for i in range(len(pts)))
                    if (area > 0) == (j == 0): pts.reverse()     # outer clockwise, holes counter
                    pen.moveTo(pts[0]); [pen.lineTo(q) for q in pts[1:]]; pen.closePath()
            n = nm(ch)+('' if v == 0 else f'.c{v}')
            order.append(n); glyphs[n] = pen.glyph(); metrics[n] = (round(W+2*side), 0); sets[v].append(n)
        cmap[ord(ch)] = nm(ch)
        lo = ch.lower()
        if len(lo) == 1 and lo != ch: cmap[ord(lo)] = nm(ch)
    fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
    gl = fb.font['glyf']; fb.setupHorizontalMetrics({n: (metrics[n][0], getattr(gl[n], 'xMin', 0) or 0) for n in order})
    fb.setupHorizontalHeader(ascent=860, descent=-140, lineGap=0)
    fb.setupNameTable({'familyName': name, 'styleName': 'Regular', 'uniqueFontIdentifier': f'{name} 1.000', 'fullName': name, 'psName': name.replace(' ', '')+'-Regular', 'version': 'Version 1.000',
        'copyright': 'Copyright 2026 Tiziano AI', 'licenseDescription': 'This Font Software is licensed under the SIL Open Font License, Version 1.1.', 'licenseInfoURL': 'https://openfontlicense.org'})
    fb.setupOS2(version=4, sTypoAscender=860, sTypoDescender=-140, sTypoLineGap=0, usWinAscent=1060, usWinDescent=220, sCapHeight=800, sxHeight=800, usWeightClass=900, fsType=0, achVendID='NONE', fsSelection=0x40|0x80)
    fb.setupPost()
    base_kern = {('L','T'):-90,('L','Y'):-90,('L','V'):-80,('T','A'):-80,('A','T'):-80,('A','V'):-90,('V','A'):-90,('A','Y'):-90,('Y','A'):-90,('P','A'):-90,('F','A'):-80,('T','J'):-90,('Y','J'):-80,('A','W'):-70,('W','A'):-70,('7','4'):-40,('L','’'):-120,('R','T'):-14,('T','.'):-90,('Y','.'):-90,('F','.'):-110,('P','.'):-110,('V','.'):-90,('7','.'):-90,('T',','):-90,('Y',','):-90,('F',','):-110,('P',','):-110}
    kern = '\n'.join(f"  pos [{nm(a)} {nm(a)}.c1 {nm(a)}.c2]' {round(v*k*(.55 if ease else 1))} [{nm(b)} {nm(b)}.c1 {nm(b)}.c2];" for (a, b), v in base_kern.items())
    fea = "languagesystem DFLT dflt; languagesystem latn dflt;\n" + '\n'.join(f"@c{v} = [{' '.join(sets[v])}];" for v in range(3)) + \
      "\nfeature calt { lookup turn { sub @c0 @c0' by @c1; sub @c1 @c0' by @c2; } turn; } calt;\nfeature kern {\n"+kern+"\n} kern;\n"
    addOpenTypeFeaturesFromString(fb.font, fea)
    fb.save(out); print(out, len(order))

if __name__ == '__main__':
    import os; FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts')
    build('Nightstall', 1.0, 62, FONTS+'/Nightstall-Regular.ttf', 'r', 15)
    build('Nightstall Wide', 1.42, 74, FONTS+'/Nightstall-Wide.ttf', 'w', 17)
    build('Nightstall Narrow', .70, 48, FONTS+'/Nightstall-Narrow.ttf', 'n', 13)
    build('Nightstall Small', 1.12, 92, FONTS+'/Nightstall-Small.ttf', 's', 36, ease=17, hand=4)
