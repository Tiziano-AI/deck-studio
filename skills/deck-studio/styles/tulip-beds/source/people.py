"""People and a boat from straight above. From up there a person is a hat; the shadow says who it is. 1 unit = 1 m.
   bl.sh people.py OUTDIR [cutter basket barge band villager0 ... villager5]"""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from plants import *
out=argv[0]; want=argv[1:]
C=dict(straw=(0.80,0.58,0.26),band=(0.50,0.01,0.01),shirt=(0.05,0.16,0.42),denim=(0.035,0.06,0.13),skin=(0.52,0.27,0.16),boot=(0.03,0.025,0.02),
       red=(0.55,0.012,0.012),white=(0.82,0.80,0.74),black=(0.012,0.012,0.015),gold=(0.95,0.60,0.16),yellow=(0.90,0.55,0.02),teal=(0.02,0.24,0.25),pink=(0.80,0.25,0.34),leaf=(0.09,0.20,0.06))
M={}
def mat(k):
    if k not in M or M[k].name not in bpy.data.materials: M[k]=plain(k,C[k],0.22 if k=='gold' else 0.7,1.0 if k=='gold' else 0.0)
    return M[k]
class Group:
    """parts placed in a person's own frame: x ahead, y to the left, z up"""
    def __init__(s,x=0,y=0,face=0,k=1.0): s.M=Matrix.Translation((x,y,0))@Matrix.Rotation(face,4,'Z')@Matrix.Scale(k,4); s.o=[]
    def add(s,o,loc=(0,0,0),rot=(0,0,0),sc=(1,1,1),m=None):
        o.matrix_world=s.M@Matrix.Translation(loc)@(Matrix.Rotation(rot[2],4,'Z')@Matrix.Rotation(rot[1],4,'Y')@Matrix.Rotation(rot[0],4,'X'))@Matrix.Diagonal((*sc,1))
        if m: o.data.materials.clear(); o.data.materials.append(mat(m))
        s.o.append(o); return o
    def ball(s,loc,r,m,rot=(0,0,0)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,radius=1); o=bpy.context.object; bpy.ops.object.shade_smooth(); return s.add(o,loc,rot,r if isinstance(r,tuple) else (r,r,r),m)
    def tube(s,pts,r,m):
        """a limb through pts; r is one radius or one per point"""
        cv=bpy.data.curves.new('t','CURVE'); cv.dimensions='3D'; cv.bevel_depth=1; cv.bevel_resolution=5; cv.use_fill_caps=True; sp=cv.splines.new('BEZIER'); sp.bezier_points.add(len(pts)-1)
        for i,(b,p) in enumerate(zip(sp.bezier_points,pts)): b.co=p; b.handle_left_type=b.handle_right_type='AUTO'; b.radius=r[i] if isinstance(r,(tuple,list)) else r
        o=bpy.data.objects.new('t',cv); link(o); return s.add(o,m=m)
    def cyl(s,loc,r,h,m,rot=(0,0,0),r2=None,bev=0.0):
        bpy.ops.mesh.primitive_cone_add(vertices=48,radius1=r,radius2=r if r2 is None else r2,depth=h); o=bpy.context.object
        if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=3
        return s.add(o,loc,rot,m=m)
    def ring(s,loc,R,r,m,rot=(0,0,0),sc=(1,1,1)):
        bpy.ops.mesh.primitive_torus_add(major_radius=R,minor_radius=r,major_segments=64); o=bpy.context.object; bpy.ops.object.shade_smooth(); return s.add(o,loc,rot,sc,m)
    def straw_hat(s,x,y,z,tilt=0.0,m='straw',R=0.25):
        v=[];f=[]; prof=[(R,-.02),(R*.97,0),(R*.62,.015),(R*.47,.02),(R*.45,.07),(R*.40,.115),(R*.25,.135),(0.001,.14)]; n=64
        for i,(r,h) in enumerate(prof):
            for j in range(n): a=j*2*math.pi/n; w=.018*math.sin(2*a+1)*(r/R)**3; v.append((r*1.06*math.cos(a),r*math.sin(a),h+w))
        for i in range(len(prof)-1):
            for j in range(n): f.append((i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j))
        nn=N('weave'); p=nn.a('TexCoord').outputs['Object']; q=nn.a('SeparateXYZ',{0:p}); rad=nn.math('SQRT',nn.math('ADD',nn.math('MULTIPLY',q.outputs[0],q.outputs[0]),nn.math('MULTIPLY',q.outputs[1],q.outputs[1])))
        k=nn.math('ADD',nn.math('MULTIPLY',nn.math('SINE',nn.math('MULTIPLY',rad,420)),.16),.84); c=nn.mix(1.0,(*C[m],1),nn.a('CombineColor',{0:k,1:k,2:k}).outputs[0],'MULTIPLY')
        b=nn.a('BsdfPrincipled',{'Base Color':c,'Roughness':.75}); nn.l(b.outputs[0],nn.out.inputs[0]); o=mesh('hat',v,f,nn.m,True); s.add(o,(x,y,z),(0,tilt,0)); s.ring((x,y,z+.035),R*.47,.012,'band' if m=='straw' else 'white',(0,tilt,0),(1.06,1,1.6))
def legs(g,stride,m,shoe='boot',hip=.90,x0=0):
    for sg in(-1,1): f=stride*sg; g.tube([(x0,.09*sg,hip),(x0+f*.55+.03,.10*sg,hip*.52),(x0+f,.10*sg,.08)],[.095,.07,.05],m); g.ball((x0+f+.07,.10*sg,.05),(.14,.055,.05),shoe)
def cutter(g):
    """bent over the row, both hands at the stems"""
    legs(g,.16,'denim',hip=.86,x0=-.16); g.ball((-.14,0,.92),(.15,.17,.14),'denim')
    g.tube([(-.14,0,.92),(.06,0,1.16),(.26,0,1.24)],[.16,.185,.15],'shirt'); g.ball((.20,0,1.22),(.13,.23,.11),'shirt')
    for sg in(-1,1):
        g.tube([(.22,.20*sg,1.22),(.42,.29*sg,.95),(.60,.13*sg,.72)],[.072,.058,.045],'shirt'); g.ball((.66,.10*sg,.70),(.06,.045,.04),'skin')
        g.tube([(-.10,.08*sg,1.02),(.10,.09*sg,1.33),(.26,.08*sg,1.32)],.018,'denim')
    g.ball((.40,0,1.30),.105,'skin'); g.straw_hat(.42,0,1.36,.35)
def march(g,step,jacket='red',arms=None,cap=True):
    legs(g,.26*step,'black',hip=.92); g.tube([(0,0,.90),(0,0,1.18),(.01,0,1.42)],[.125,.15,.13],jacket); g.ball((0,0,1.43),(.105,.225,.085),jacket)
    for sg in(-1,1): g.ball((0,.20*sg,1.49),(.07,.06,.02),'gold')
    for (el,ha),sg in zip(arms or [((.10*step,.28,1.16),(.26*step,.24,.98)),((-.10*step,-.28,1.16),(-.26*step,-.24,.98))],(1,-1)): g.tube([(0,.22*sg,1.43),el,ha],[.062,.052,.042],jacket); g.ball(ha,.045,'white')
    g.ball((.02,0,1.63),(.095,.085,.11),'skin')
    if cap: g.cyl((.01,0,1.73),.125,.06,'red',r2=.150); g.cyl((.01,0,1.775),.158,.03,'white',bev=.012); g.cyl((.11,0,1.70),.085,.012,'black',(0,.25,0)); g.ball((.01,0,1.795),.018,'gold')
def hands(x,y,z,w=.12): return [((.16,.27,1.18),(x,y+w,z)),((.16,-.27,1.18),(x,y-w,z))]
def horn(g,a,b,R,r=.016):
    """a brass bell that opens along a to b"""
    a,b=Vector(a),Vector(b); d=(b-a); L=d.length; prof=[(0,r),(.45,r*1.3),(.70,R*.30),(.86,R*.55),(.95,R*.82),(1.0,R)]; n=40; v=[];f=[]; q=d.to_track_quat('Z','Y')
    for t,k in prof:
        for j in range(n): v.append(tuple(a+q@Vector((k*math.cos(j*2*math.pi/n),k*math.sin(j*2*math.pi/n),t*L))))
    for i in range(len(prof)-1):
        for j in range(n): f.append((i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j))
    g.add(mesh('bell',v,f,None,True),m='gold'); g.ring(tuple(b),R,.010,'gold',(0,math.acos(d.normalized().z),math.atan2(d.y,d.x)))
def tuba(g,s): march(g,s,arms=hands(.24,.05,1.15)); g.ring((.02,.02,1.25),.36,.045,'gold',(.5,.35,0)); g.tube([(-.20,.22,1.35),(-.25,.20,1.75),(-.12,.10,1.98)],[.045,.055,.07],'gold'); horn(g,(-.14,.10,1.92),(.20,.02,2.18),.31,.07)
def trombone(g,s): march(g,s,arms=[((.18,.26,1.40),(.30,.06,1.50)),((.26,-.24,1.36),(.72,-.02,1.46))]); [g.tube([(.10,y,1.55),(.95,y,1.46)],.013,'gold') for y in(-.05,.03)]; g.tube([(.95,-.05,1.46),(1.0,-.01,1.455),(.95,.03,1.46)],.013,'gold'); horn(g,(-.10,.14,1.60),(.55,.13,1.52),.12); g.tube([(.10,.03,1.55),(-.12,.08,1.60),(-.10,.14,1.60)],.013,'gold')
def trumpet(g,s): march(g,s,arms=[((.20,.28,1.44),(.30,.05,1.52)),((.20,-.28,1.44),(.36,-.05,1.52))]); horn(g,(.12,0,1.57),(.62,0,1.55),.075,.012); g.tube([(.20,.0,1.50),(.45,.0,1.49)],.02,'gold')
def snare(g,s): march(g,s,arms=[((.14,.30,1.14),(.26,.13,1.10)),((.14,-.30,1.14),(.26,-.13,1.12))]); g.cyl((.34,0,.92),.185,.20,'red'); g.cyl((.34,0,1.025),.178,.012,'white'); g.ring((.34,0,1.03),.185,.012,'gold'); g.tube([(.24,.14,1.11),(.42,.03,1.05)],.009,'straw'); g.tube([(.24,-.14,1.13),(.42,-.04,1.09)],.009,'straw')
def bassdrum(g,s): march(g,s,arms=[((.12,.34,1.16),(.30,.33,1.12)),((.12,-.34,1.16),(.30,-.33,1.16))]); g.cyl((.42,0,1.12),.36,.34,'red',(math.pi/2,0,0)); [g.cyl((.42,.176*q,1.12),.345,.012,'white',(math.pi/2,0,0)) for q in(-1,1)]; [g.ring((.42,.165*q,1.12),.362,.018,'gold',(math.pi/2,0,0)) for q in(-1,1)]; [g.ball((.36,.36*q,1.16),.05,'white') for q in(-1,1)]
def cymbals(g,s): march(g,s,arms=[((.18,.32,1.20),(.36,.22,1.28)),((.18,-.32,1.20),(.36,-.22,1.28))]); [g.cyl((.40,.17*q,1.30),.21,.02,'gold',(q*.95,0,0),r2=.05) for q in(-1,1)]
def leader(g,s): march(g,s,arms=[((.06,.34,1.30),(.20,.42,1.52)),((-.10,-.28,1.16),(-.24,-.24,.98))],cap=False); g.cyl((.01,0,1.84),.115,.24,'black',r2=.13,bev=.02); g.ball((.10,0,1.92),(.03,.05,.07),'gold'); g.tube([(.10,.52,.95),(.34,.32,2.20)],.016,'white'); g.ball((.35,.31,2.26),.065,'gold')
def scene(name,w,h,ppm,make,samples=128,**kw):
    if want and name not in want: return
    M.clear(); stage(w,h,samples,**kw); bpy.ops.mesh.primitive_plane_add(size=80); bpy.context.object.is_shadow_catcher=True
    make(); ortho(w/ppm if w>h else h/ppm,(0,0,40)); render(f'{out}/{name}.png'); print('ok',name)
def heads(pts,cols,R,name):
    """loose flower heads on pts, their own weight in every direction"""
    rnd=random.Random(7); st=plain('hs',(0.05,0.03,0.02)); pi=plain('hp',(0.45,0.46,0.12))
    for ci,c in enumerate(cols):
        m=petal_mat(c,COL[c]); src=[flower(f'{name}{c}{k}',m,st,pi,k*5+ci,[.30,.45,.62][k],R,12,8) for k in range(3)]
        for i,p in enumerate(pts[ci::len(cols)]):
            o=bpy.data.objects.new('h',src[i%3].data); link(o); o.location=p; k=rnd.uniform(.85,1.2); o.scale=(k,k,k); o.rotation_euler=(rnd.gauss(0,.6),rnd.gauss(0,.6),rnd.uniform(0,6.28))
        for o in src: o.location=(0,0,-9)
def one_cutter(): cutter(Group(-.70,.55))
def basket():
    g=Group(-.24,.20); g.cyl((0,0,.17),.21,.34,'straw',r2=.25); [g.ring((0,0,z),.215+.10*z,.014,'straw') for z in(.05,.12,.19,.26)]; g.ring((0,0,.34),.255,.022,'straw'); g.tube([(0,.25,.34),(0,.17,.52),(0,-.17,.52),(0,-.25,.34)],.014,'straw')
    r=random.Random(3); heads([(-.24+q*math.cos(a),.20+q*math.sin(a),.30+.10*(1-(q/.24)**2)+r.uniform(0,.03)) for q,a in((.225*math.sqrt(r.random()),r.uniform(0,6.28)) for _ in range(90))],['pink'],.042,'b')
def barge():
    L,B=7.0,1.62; g=Group(); prof=[]   # lies in the middle of the picture
    for i in range(61): s=-math.cos(math.pi*i/60); prof.append((s*L/2,B/2*(1-abs(s)**4.2)**.72+.03*(1-abs(s))))
    ring=[(q,w) for q,w in prof]+[(q,-w) for q,w in prof[::-1]]; n=len(ring); lv=[(.90,.0,0),(1.0,.34,0),(1.012,.36,1),(1.012,.41,1),(.955,.41,1),(.955,.36,1),(.93,.36,0),(.88,.12,0)]; v=[];f=[];mi=[]
    for k,z,_ in lv: v+=[(q*(1-(1-k)*B/L),w*k,z+.13*abs(q/(L/2))**3*(z>.3)) for q,w in ring]
    for a in range(len(lv)-1):
        for i in range(n): f.append((a*n+i,a*n+(i+1)%n,(a+1)*n+(i+1)%n,(a+1)*n+i)); mi.append(1 if lv[a][2] and lv[a+1][2] else 0)
    f.append(tuple(range((len(lv)-1)*n,len(lv)*n))); mi.append(0)
    def wood(nm,c,rough):
        w=N(nm); p=w.a('TexCoord').outputs['Object']; t=w.a('TexNoise',{'Vector':w.a('Mapping',{'Vector':p,'Scale':(1.4,22,22)}).outputs[0],'Scale':1.6,'Detail':6}).outputs[0]
        b=w.a('BsdfPrincipled',{'Base Color':w.mix(t,tuple(x*.40 for x in c),tuple(min(1,x*1.35) for x in c)),'Roughness':rough}); w.l(b.outputs[0],w.out.inputs[0]); return w.m
    o=mesh('hull',v,f,wood('tar',(.030,.050,.045),.5)); o.data.materials.append(wood('rail',(.62,.56,.44),.6)); o.data.polygons.foreach_set('material_index',mi)
    pl=wood('plank',(.40,.27,.15),.7)
    for x,wd in((-2.55,.95),(-2.30,1.08),(-2.05,1.18),(2.62,.86)):
        bpy.ops.mesh.primitive_cube_add(size=1); c=bpy.context.object; c.scale=(.22,wd,.035); c.location=(x,0,.36); c.data.materials.append(pl); bv=c.modifiers.new('b','BEVEL'); bv.width=.008
    r=random.Random(5); pts=[]
    while len(pts)<4600:
        x=r.uniform(-1.80,2.40); y=r.uniform(-.70,.70); e=1-((x-.3)/2.15)**4-(y/.70)**4
        if e>0: pts.append((x,y,.16+.36*min(1,e*1.3)*(1-.35*(y/.7)**2)+r.uniform(-.02,.05)))
    heads(pts,['red','yellow','pink','white','orange','crimson'],.050,'h')
    h=Group(-2.62,.02,0); legs(h,.18,'denim'); h.tube([(0,0,.90),(.02,0,1.18),(.06,0,1.42)],[.125,.15,.13],'yellow'); h.ball((.06,0,1.43),(.105,.225,.085),'yellow'); h.tube([(.06,.22,1.43),(.18,.40,1.25),(.20,.60,1.22)],[.062,.05,.042],'yellow'); h.tube([(.06,-.22,1.43),(.20,.02,1.28),(.14,.52,1.40)],[.062,.05,.042],'yellow'); h.ball((.20,.62,1.22),.045,'skin'); h.ball((.14,.56,1.42),.045,'skin')
    h.ball((.08,0,1.63),(.095,.085,.11),'skin'); h.straw_hat(.08,0,1.70,.05); h.tube([(.55,.75,-.1),(-.75,.38,2.9)],.02,'straw')
def band():
    rows=[(leader,),(trumpet,trombone,trumpet),(trombone,trumpet,trombone),(snare,bassdrum,cymbals),(tuba,snare,tuba)]; x=2.52; r=random.Random(2)
    for k,row in enumerate(rows):
        for j,who in enumerate(row): who(Group(x+r.uniform(-.06,.06)-.45,(j-(len(row)-1)/2)*1.0+.95+r.uniform(-.05,.05),r.uniform(-.05,.05)),1 if (k+j)%2 else -1)
        x-=1.5
def villager(i):
    """one of six people for the side of the road, in the upper left of a square so that the shadow fits"""
    r=random.Random(9+i); c=['teal','yellow','pink','white','shirt','leaf'][i]; hat=['straw','red','teal','straw','white','yellow'][i]; up=i in(1,4)
    g=Group(-1.05,.92,r.uniform(1.0,2.2),.62 if i==2 else r.uniform(.93,1.02)); legs(g,.05,'denim' if i%2 else 'black')
    g.tube([(0,0,.88),(0,0,1.16),(.02,0,1.42)],[.14,.155,.13],c); g.ball((.01,0,1.43),(.11,.22,.085),c); g.ball((.03,0,1.63),(.095,.085,.11),'skin')
    for sg in(-1,1):
        e,ha=(((.10,.33*sg,1.60),(.16,.24*sg,1.95)) if up or (i==2 and sg>0) else ((.04,.29*sg,1.16),(.20,.20*sg,1.04))); g.tube([(0,.22*sg,1.43),e,ha],[.062,.05,.042],c); g.ball(ha,.045,'skin')
    g.straw_hat(.03,0,1.70,0,hat,.25 if hat=='straw' else .16)
    if i==2: g.tube([(.16,.24,1.95),(.18,.30,2.3),(.20,.38,2.6)],.008,'white'); g.ball((.20,.40,2.85),(.27,.27,.32),'red')
    if i==3: # with a bicycle
        [g.ring((.45+q,.55,.35),.34,.016,'black',(math.pi/2,0,0)) for q in(-.52,.52)]; g.tube([(-.07,.55,.35),(.20,.55,.80),(.80,.55,.86),(.97,.55,.35)],.018,'red'); g.tube([(.20,.55,.80),(.40,.55,.32),(.80,.55,.86)],.018,'red'); g.tube([(.68,.28,1.02),(.80,.55,1.06),(.68,.82,1.02)],.014,'black'); g.ball((.16,.55,.93),(.13,.09,.04),'boot')
scene('cutter',620,520,200,one_cutter,exposure=.35); scene('basket',260,220,200,basket,exposure=.35); scene('barge',1560,780,190,barge,96,exposure=.45)
scene('band',1560,800,150,band,exposure=.35)
for i in range(6): scene(f'villager{i}',396,360,120,lambda: villager(i),exposure=.35)      # joined side by side into villagers.webp
