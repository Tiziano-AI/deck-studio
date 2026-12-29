"""Jointed cut-paper people for this style: fourteen poses, each printed as SVG paths in the four inks p r t n.

    python3 people.py stride 400 900 1.0 r t      # pose, x, ground y, height factor, coat ink, leg ink
or import a pose: stride(400, 900, 1, coat='r', legs='t', face='n').svg()
f=-1 turns a person round; another sd recuts every edge. Paste the result inside the sheet's drawing <g>.
Local space: ground at y=0, up is +y, faces right, a grown-up is about 245 tall.
To add a pose, start from the hips: put the weight over one foot, bend the other knee, lean the coat, then give the hands a job."""
import math, random
def rot(p,a,c=(0,0)):
    a=math.radians(a); x,y=p[0]-c[0],p[1]-c[1]
    return (c[0]+x*math.cos(a)+y*math.sin(a), c[1]-x*math.sin(a)+y*math.cos(a))   # +a leans right
def limb(P,W):
    L=[];Rr=[]
    n=len(P)
    for i,(p,w) in enumerate(zip(P,W)):
        def d(a,b):
            l=math.dist(a,b) or 1; return ((b[0]-a[0])/l,(b[1]-a[1])/l)
        if i==0: u=d(P[0],P[1])
        elif i==n-1: u=d(P[-2],P[-1])
        else:
            u1,u2=d(P[i-1],p),d(p,P[i+1]); u=(u1[0]+u2[0],u1[1]+u2[1]); l=math.hypot(*u) or 1; u=(u[0]/l,u[1]/l)
            c=max(.6,u[0]*u1[0]+u[1]*u1[1]); w=w/c
        L.append((p[0]-u[1]*w/2,p[1]+u[0]*w/2)); Rr.append((p[0]+u[1]*w/2,p[1]-u[0]*w/2))
    return L+Rr[::-1]
HEAD=[(-13,14),(3,19),(13,10),(14,1),(19,-4),(13,-7),(11,-17),(-2,-22),(-13,-15),(-19,-3)]
HAIR={'crop':[(-25,-9),(-21,20),(3,27),(18,16),(-1,6),(-10,-16)],
 'bob':[(-27,-24),(-25,17),(-6,28),(12,24),(18,13),(0,8),(-4,-10),(-10,-22)],
 'bun':[(-20,-6),(-23,9),(-34,14),(-37,26),(-27,33),(-16,26),(1,27),(17,17),(-1,7),(-9,-12)],
 'tail':[(-19,-6),(-24,6),(-40,2),(-56,-14),(-46,8),(-27,22),(2,27),(18,16),(-1,6),(-9,-14)],
 'cap':[(-24,-4),(-23,14),(-12,27),(8,26),(17,14),(35,8),(33,4),(12,6),(-4,6),(-10,-8)],
 'beanie':[(-22,2),(-20,22),(-6,34),(8,31),(18,14),(16,8),(-6,8)],
 'hat':[(-40,8),(-39,1),(-23,2),(-18,34),(4,37),(12,8),(31,17),(32,10),(6,-1),(-20,3)]}
BACKHEAD=[(-16,9),(-7,22),(8,22),(16,10),(14,-20),(-14,-22)]
class Fig:
    def __init__(s,x,gy,h=1.0,face=1,seed=1,turn=0): s.x,s.gy,s.h,s.f,s.o,s.rng,s.turn=x,gy,h,face,[],random.Random(seed),turn
    def add(s,cls,P,j=1.0):
        q=[]
        for x,y in (P if not s.turn else [rot(p,s.turn) for p in P]):
            q.append((s.x+s.f*s.h*x+s.rng.uniform(-j,j), s.gy-s.h*y+s.rng.uniform(-j,j)))
        s.o.append(f'<path class="{cls}" d="M'+'L'.join(f'{a:.1f} {b:.1f}'.replace('.0 ',' ') for a,b in q)+'Z"/>'); return s
    def leg(s,c,hip,knee,ank,toe=22,flat=0,w=(25,20,14),shoe=None):
        s.add(c,limb([hip,knee,ank],w))
        a=flat; f=[(-9,7),(7,8),(toe*.6,1),(toe,-6),(toe-1,-10),(-10,-10)]
        s.add(shoe or c,[rot((ank[0]+x,ank[1]+y),a,ank) for x,y in f],.8); return s
    def arm(s,c,sh,el,ha,w=(19,17,12),hand=None):
        s.add(c,limb([sh,el,ha],w))
        if hand:
            l=math.dist(el,ha) or 1; u=((ha[0]-el[0])/l,(ha[1]-el[1])/l)
            s.add(hand,[(ha[0]-u[1]*6,ha[1]+u[0]*6),(ha[0]+u[0]*9-u[1]*5,ha[1]+u[1]*9+u[0]*5),(ha[0]+u[0]*12+u[1]*3,ha[1]+u[1]*12-u[0]*3),(ha[0]+u[1]*6,ha[1]-u[0]*6)],.7)
        return s
    def coat(s,c,sections):
        """sections from collar to hem: (x,y,half width left,half width right,tilt degrees)"""
        L=[];Rr=[]
        for x,y,a,b,t in sections: L.append(rot((x-a,y),t,(x,y))); Rr.append(rot((x+b,y),t,(x,y)))
        s.add(c,L+Rr[::-1]); return s
    def head(s,face,hair,c,tilt=0,style='crop',flip=False,k=1.0):
        m=-1 if flip else 1
        t=lambda P:[rot((c[0]+m*x*k,c[1]+y*k),tilt,(c[0],c[1]-22*k)) for x,y in P]
        s.add(face,t(HEAD),.8); s.add(hair,t(HAIR[style]),.9); return s
    def back(s,hair,c,tilt=0,k=1.0):
        s.add(hair,[rot((c[0]+x*k,c[1]+y*k),tilt,(c[0],c[1]-22*k)) for x,y in BACKHEAD]); return s
    def svg(s): return '<g data-part="person">'+''.join(s.o)+'</g>'

# --- the cast: coat, legs, face, hair are inks (p r t n); every pose has one weight-bearing leg and one that isn't
def leader(x,gy,h=1,f=1,sd=1,coat='n',legs='t',face='r',hair='n'):
    """pulled along by a small hand at (80,110)"""
    A=Fig(x,gy,h,f,sd).leg(legs,(-2,100),(-10,54),(-22,10)).leg(legs,(8,100),(22,56),(20,10))
    A.coat(coat,[(24,200,13,13,16),(20,186,26,25,14),(8,140,30,31,6),(0,86,38,34,-4)]).head(face,hair,(36,220),10,'bun')
    return A.arm(coat,(28,184),(50,136),(80,110),hand=face)
def child(x,gy,h=1,f=1,sd=1,coat='r',legs='n',face='n',hair='n',sleeve='n'):
    K=Fig(x,gy,h,f,sd).leg(legs,(0,58),(-16,34),(-34,12),toe=15,flat=38,w=(17,14,10)).leg(legs,(5,58),(20,42),(17,8),toe=16,w=(17,14,10))
    K.coat(coat,[(22,116,8,9,20),(20,107,16,17,18),(8,80,18,20,10),(-1,48,23,24,0)]).arm(coat,(14,106),(-10,104),(-30,112),w=(12,11,9))
    return K.head(face,hair,(34,133),4,'tail',k=.86).arm(sleeve,(26,104),(46,112),(68,132),w=(13,11,9),hand=face)
def noodles(x,gy,h=1,f=1,sd=1,coat='r',legs='n',face='t',hair='n',bowl='n',food='p'):
    E=Fig(x,gy,h,f,sd).leg(legs,(-4,100),(-16,54),(-14,10)).leg(legs,(8,100),(16,55),(28,10))
    E.coat(coat,[(20,198,13,13,24),(15,186,27,26,20),(2,140,29,31,8),(-2,88,34,33,-4)])
    E.add(food,[(63,188),(70,188),(80,146),(70,146)],.5).head(face,hair,(42,211),30,'bob')
    E.add(bowl,[(56,150),(100,150),(91,126),(66,125)]).arm(coat,(16,178),(34,136),(66,134),w=(20,17,12),hand=face)
    return E.add(bowl,[(86,196),(90,198),(80,148),(76,149)],.4).add(bowl,[(94,194),(98,195),(85,148),(81,149)],.4)
def laugh(x,gy,h=1,f=1,sd=1,coat='t',legs='n',face='r',hair='n',cup='r'):
    H=Fig(x,gy,h,f,sd).leg(legs,(4,96),(2,52),(-2,10)).leg(legs,(-4,96),(24,58),(38,14),flat=-18)
    H.coat(coat,[(-14,198,13,13,-12),(-12,186,26,25,-10),(2,142,29,32,-4),(6,56,42,40,4)]).head(face,hair,(-18,219),-20,'hat')
    H.arm(coat,(-8,178),(26,140),(44,172),hand=face); return H.add(cup,[(36,206),(60,205),(55,178),(41,178)])
def stride(x,gy,h=1,f=1,sd=1,coat='n',legs='t',face='r',hair='n',scarf='r',bag='r',hand='t'):
    W=Fig(x,gy,h,f,sd).leg(legs,(-4,102),(-22,58),(-58,26),toe=22,flat=48).leg(legs,(6,102),(34,64),(52,12),flat=-14)
    W.add(scarf,[(8,206),(-22,212),(-48,198),(-66,206),(-62,186),(-42,184),(-16,194),(6,192)]).arm(coat,(4,180),(-22,150),(-44,124),hand=hand)
    W.add(bag,[(-60,120),(-34,116),(-44,68),(-84,78)]).coat(coat,[(20,199,13,13,12),(17,186,26,26,10),(6,140,29,31,4),(-6,88,44,30,-8)])
    return W.head(face,hair,(31,219),6,'crop').arm(coat,(22,182),(44,146),(70,150),hand=face)
def shoulders(x,gy,h=1,f=1,sd=1,coat='t',legs='n',face='r',hair='n',kid='r',kidlegs='n',lamp='r'):
    D=Fig(x,gy,h,f,sd).leg(legs,(-6,100),(-14,54),(-18,10)).leg(legs,(8,100),(24,56),(26,10))
    D.coat(coat,[(4,198,14,13,3),(3,185,30,29,-4),(2,140,28,30,0),(0,86,35,34,3)])
    D.leg(kidlegs,(4,232),(22,204),(26,166),toe=15,flat=12,w=(17,15,11)).head(face,hair,(10,216),-6,'cap')
    D.coat(kid,[(20,298,8,8,20),(18,290,17,17,18),(6,262,17,18,8),(0,240,19,21,0)]).head(face,hair,(33,315),4,'beanie',k=.84)
    D.arm(kid,(26,288),(48,306),(70,322),w=(13,11,9),hand=kidlegs).arm(kid,(8,286),(-14,264),(-4,244),w=(13,11,9))
    D.arm(coat,(-20,184),(-8,146),(16,158),hand=face)
    return D.add(lamp,[(64,368),(86,376),(103,354),(94,331),(70,327),(57,347)])
def couple(x,gy,h=1,f=1,sd=1,coat='r',legs='n',hair='n',coat2='n',legs2='t',hair2='n',hand='n',hand2='t'):
    B=Fig(x,gy,h,f,sd).leg(legs,(-14,96),(-18,54),(-22,8),toe=10).leg(legs,(12,96),(20,54),(8,8),toe=14)
    B.coat(coat,[(8,198,13,14,8),(5,184,30,31,9),(-3,140,30,30,0),(-4,86,35,34,-6)]).back(hair,(17,219),15).arm(coat,(-26,178),(-40,136),(-30,98),hand=hand)
    C=Fig(x+76*h*f,gy,h,f,sd+50).leg(legs2,(-10,92),(-16,52),(-4,8),toe=-12).leg(legs2,(14,92),(18,50),(20,8),toe=14)
    C.coat(coat2,[(-10,180,13,13,-10),(-7,167,31,30,-10),(3,126,30,30,0),(4,70,38,37,6)]).back(hair2,(-20,200),-14).arm(coat2,(24,160),(42,122),(26,92),hand=hand2)
    C.arm(coat,(-52,168),(-20,132),(14,124),w=(20,17,13),hand=hand); B.o+=C.o; return B
def skewer(x,gy,h=1,f=1,sd=1,coat='n',legs='n',face='r',hair='n',food='r',hand='r'):
    S=Fig(x,gy,h,f,sd).leg(legs,(6,100),(6,54),(0,10)).leg(legs,(-4,100),(24,60),(20,22),toe=20,flat=36)
    S.coat(coat,[(-14,198,13,13,-14),(-12,186,26,26,-12),(0,140,30,31,-5),(4,86,34,37,4)]).head(face,hair,(-18,220),-38,'crop')
    S.add(food,[(2,244),(56,276),(58,272),(4,240)],.4).add(food,[(12,258),(24,265),(30,254),(18,246)]).add(food,[(29,268),(41,275),(47,264),(35,257)])
    return S.arm(coat,(-4,182),(34,206),(56,262),hand=hand).arm(coat,(-10,176),(12,138),(36,146),hand=hand)
def goodbye(x,gy,h=1,f=1,sd=1,coat='r',legs='t',face='n',hair='n',bag='n'):
    G=Fig(x,gy,h,f,sd).leg(legs,(-4,102),(-20,60),(-54,22),flat=44).leg(legs,(6,102),(32,62),(42,10),flat=-10)
    G.arm(coat,(20,182),(38,142),(46,104),hand=face).add(bag,[(34,102),(60,100),(68,56),(28,58)])
    G.coat(coat,[(14,198,13,13,10),(12,186,27,26,8),(4,140,29,31,3),(-4,88,41,30,-8)])
    return G.head(face,hair,(20,219),-4,'bob',flip=True).arm(coat,(0,184),(-32,196),(-44,244),hand=face)
def lean(x,gy,h=1,f=1,sd=1,coat='n',legs='t',face='r',hair='n',cup='t'):
    Q=Fig(x,gy,h,f,sd).leg(legs,(-14,94),(-4,52),(8,10)).leg(legs,(-6,94),(22,56),(40,10),flat=-12)
    Q.coat(coat,[(-26,196,13,13,-12),(-24,184,26,26,-11),(-13,140,29,31,-7),(-6,58,40,37,-5)]).head(face,hair,(-26,217),8,'hat')
    return Q.arm(coat,(-18,178),(2,144),(30,158),hand=face).add(cup,[(24,192),(48,190),(44,163),(30,162)])
# towed: the arms hold the rope at height 104, the heels dig in
def towed(x,gy,h=1,f=1,sd=1,coat='n',legs='r',face='r',hair='n',bag='p',style='crop'):
    T=Fig(x,gy,h,f,sd).arm(coat,(-26,180),(-54,150),(-78,132),hand=face).add(bag,[(-92,130),(-66,124),(-72,76),(-112,86)])
    T.leg(legs,(-6,98),(18,56),(34,12),flat=-22).leg(legs,(-10,98),(34,68),(62,16),flat=-26)
    T.coat(coat,[(-34,196,13,13,-18),(-31,184,26,26,-17),(-16,140,29,31,-9),(-10,86,36,35,-2)]).head(face,hair,(-36,218),-6,style)
    return T.arm(coat,(-22,178),(14,148),(56,108),hand=face)
def swept(x,gy,h=1,f=1,sd=1,coat='n',legs='n',face='r',hair='n'):
    """a long coat blown back, one hand on the rope, one behind her for the child"""
    T=Fig(x,gy,h,f,sd).leg(legs,(-10,96),(-20,52),(-46,20),flat=40).leg(legs,(4,96),(30,58),(38,10),flat=-12)
    T.arm(coat,(4,180),(-30,168),(-62,164),hand=face).coat(coat,[(14,198,13,13,8),(11,186,26,26,7),(2,142,29,31,2),(-14,52,54,40,-10)])
    return T.head(face,hair,(22,219),6,'hat').arm(coat,(16,180),(38,140),(66,112),hand=face)
def flying(x,gy,h=1,f=1,sd=1,turn=38,coat='r',legs='n',face='r',hair='n'):
    """a child off the ground, held by one hand at (0,0)"""
    K=Fig(x,gy,h,f,sd,turn).leg(legs,(-66,-14),(-88,2),(-112,-4),toe=16,flat=70,w=(17,14,10)).leg(legs,(-66,-22),(-92,-34),(-118,-26),toe=16,flat=96,w=(17,14,10))
    K.coat(coat,[(-22,-2,8,9,78),(-28,-6,16,17,76),(-50,-14,18,20,70),(-74,-20,22,24,62)]).arm(coat,(-28,4),(-14,4),(-2,0),w=(12,11,9),hand=face)
    return K.head(face,hair,(-12,-20),34,'tail',k=.86)
def sweeper(x,gy,h=1,f=1,sd=1,coat='t',legs='t',face='r',hair='t',broom='r'):
    S=Fig(x,gy,h,f,sd).leg(legs,(-14,100),(-22,54),(-40,10)).leg(legs,(-4,100),(18,58),(14,10))
    S.add(broom,[(18,172),(25,174),(82,28),(75,25)],.6).add(broom,[(62,30),(92,36),(112,0),(50,2)])
    S.coat(coat,[(26,188,13,13,34),(20,177,26,26,30),(0,138,29,31,14),(-10,86,34,34,2)]).head(face,hair,(48,199),26,'beanie')
    return S.arm(coat,(14,172),(16,130),(48,104),hand=face).arm(coat,(26,170),(48,150),(34,146),hand=face)

POSES={f.__name__:f for f in (leader,child,noodles,laugh,stride,shoulders,couple,skewer,goodbye,lean,towed,swept,flying,sweeper)}
def cover(gy=966):
    return ''.join(f.svg() for f in (leader(118,gy,sd=11),child(228,gy,sd=12),noodles(436,gy,sd=13),laugh(588,gy,f=-1,sd=14),stride(742,gy,sd=15),shoulders(898,gy,sd=16),
        couple(1112,gy,sd=17),skewer(1402,gy,f=-1,sd=19),goodbye(1548,gy,f=-1,sd=20),lean(1690,gy,f=-1,sd=21)))
def queue():
    b,g=900,922; o=[]
    for f in (lean(1012,b,.8,-1,31,'n','n','r','n','n'),laugh(1108,b,.8,1,32,'n','n','r','n','p'),couple(1206,b,.8,1,33,'n','n','n','n','n','n','n','n'),leader(1392,b,.82,-1,34,'n','n','r','n'),
        skewer(1500,b,.8,1,35,'n','n','r','n','n','r'),lean(1628,b,.82,-1,36,'n','n','r','n','n'),couple(1730,b,.8,1,37,'n','n','n','n','n','n','n','n'),laugh(1886,b,.8,-1,38,'n','n','r','n','p'),
        noodles(1040,g,.92,1,41,'r','n','t','n','n','p'),laugh(1172,g,.92,-1,42,'t','n','r','n','p'),couple(1272,g,.92,1,43,'r','n','n','t','n','n','n','r'),shoulders(1458,g,.81,1,44,'t','n','r','n','r','n','r'),
        skewer(1572,g,.92,-1,45,'r','n','t','n','n','t'),leader(1672,g,.92,1,46,'t','n','r','n'),child(1774,g,.92,1,47,'r','n','r','n','r'),noodles(1868,g,.92,1,48,'t','n','r','n','n','p')): o.append(f.svg())
    return ''.join(o)
if __name__=='__main__':
    import sys
    a=sys.argv[1:]
    if not a or a[0] not in POSES: sys.exit('poses: '+' '.join(POSES))
    v=[float(q) for q in a[1:4]]+[400,900,1][len(a[1:4]):]
    print(POSES[a[0]](*v,**dict(zip(('coat','legs'),a[4:6]))).svg())
