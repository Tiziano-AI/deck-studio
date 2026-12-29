"""A ship's hull, lofted from a few formulas, in two views.
  ship.py OUT.png SAMPLES SCALE bow navy|red      head-on, cut out, one paint all over (crop two paints against each other)
  ship.py OUT.png SAMPLES SCALE along             from the water, riding high, last month's waterline still on the paint
Units are metres: x forward, y to port, z up from the keel."""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise
out,S,sc,view=argv[0],int(argv[1]),float(argv[2]),argv[3]; paint=argv[4] if len(argv)>4 else 'both'
L,B=(70 if view=='bow' else 118),10.0
smooth=lambda a,b,t:(lambda u:u*u*(3-2*u))(min(1,max(0,(t-a)/(b-a))))
def top(x): return 15.2+3.4*smooth(-34,0,x)                       # bulwark, sheering up to the bow
def stem(z): return 0.36*max(0,z-7.5)+0.012*max(0,z-7.5)**2-0.10*max(0,6-z)
def half(x,z):
    if view=='bow':                                               # finer and flared: a wine glass from ahead
        side=6.1+3.9*smooth(3,20,z)**0.9; r=3.4
        if z<r: side*=(max(0,1-((r-z)/r)**2.4))**0.42
        t=min(1,max(0,(stem(z)-x)/(30-13*smooth(8,19,z))))
        return side*(1-(1-t)**2.2)**(1.75-1.12*smooth(4,18.5,z))+0.13*min(1,t*50)**0.5
    t=(stem(z)-x)/(41-17*smooth(8,18.5,z)); t=min(1,max(0,t))
    r=2.6; side=B if z>r else B-r+math.sqrt(max(0,r*r-(r-z)**2))
    return side*(1-(1-t)**2.1)**0.93+0.16*min(1,t*60)**0.5
nz=110; verts=[];idx={};faces=[]
for s in (-1,1):
    for i in range(420):
        u=i/419
        for k in range(nz+1):
            w=k/nz
            # columns follow the raked stem: u=1 is the stem itself
            xx=-L+(L+0)*u**0.62; z=w*top(xx); x=-L+(stem(z)+L)*u**0.62
            y=half(x,z)*s
            # frames show through the plate
            amp=0 if view=='bow' else 1
            y+=amp*s*(-0.035*(0.5-0.5*math.cos(2*math.pi*x/2.4))-0.02*(0.5-0.5*math.cos(2*math.pi*z/2.9))+0.05*noise.noise(Vector((x*.22,z*.3,s*3))))*min(1,(1-u)*30)*smooth(0,3.5,top(x)-z)
            idx[s,i,k]=len(verts); verts.append((x,y,z))
    for i in range(419):
        for k in range(nz):
            q=(idx[s,i,k],idx[s,i+1,k],idx[s,i+1,k+1],idx[s,i,k+1]); faces.append(q if s<0 else q[::-1])
reset(int((960 if view=='bow' else 1920)*sc),int(1080*sc),S,view='AgX',look='AgX - Medium High Contrast',film=view=='bow')
n=N('hull'); M=n.math; pos=n.a('NewGeometry').outputs['Position']; sp=n.a('SeparateXYZ',{'Vector':pos}); X,Y,Z=sp.outputs
def noi(scale,detail=6,rough=0.6,stretch=(1,1,1),off=0):
    m=n.a('Mapping',{'Vector':pos}); m.inputs['Scale'].default_value=stretch; m.inputs['Location'].default_value=(off,0,off*1.7)
    return n.a('TexNoise',{'Vector':m.outputs[0],'Scale':scale,'Detail':detail,'Roughness':rough}).outputs[0]
def tone(fac,a,b,c): return n.ramp(fac,[(0.3,a),(0.53,b),(0.75,c)]).outputs[0]
d=noi(0.6,8,0.66)
navy=tone(d,(0.0045,0.011,0.028),(0.0065,0.018,0.043),(0.012,0.030,0.058)); red=tone(d,(0.235,0.012,0.007),(0.355,0.018,0.009),(0.43,0.038,0.018))
LINE=8.6; sea=0.0 if view=='bow' else 5.0; old=7.75
col=navy if paint=='navy' else red if paint=='red' else n.mix(M('GREATER_THAN',Z,LINE),red,navy)
salt=M('POWER',noi(1.0,7,0.62,(2.6,2.6,0.14),5),5.5); col=n.mix(M('MULTIPLY',salt,0.6,True),col,(0.30,0.35,0.39))
run=M('MULTIPLY',M('GREATER_THAN',noi(1.5,5,0.62,(2.4,2.4,0.09),11),0.665),noi(3,6)); col=n.mix(M('MULTIPLY',run,0.6),col,(0.19,0.06,0.02))
def seam(c,step,off,w):
    m=M('ABSOLUTE',M('SUBTRACT',M('PINGPONG',M('ADD',c,off),step/2),0)); return M('SUBTRACT',1,M('DIVIDE',m,w),True)
strake=M('FLOOR',M('DIVIDE',Z,2.9)); weld=M('MAXIMUM',seam(Z,2.9,0,0.05),seam(M('ADD',X,M('MULTIPLY',strake,4.1)),11.0,0,0.05))
if view=='along':
    # the load line, painted on the side: ring, line, and the marks to both sides of their post
    x0,zc=-63.0,LINE; dx=M('SUBTRACT',X,x0); dz=M('SUBTRACT',Z,zc); ab=lambda v:M('ABSOLUTE',v); lt=lambda v,k:M('LESS_THAN',v,k); both=lambda p,q:M('MULTIPLY',p,q)
    rr=M('SQRT',M('ADD',both(dx,dx),both(dz,dz))); mark=lt(ab(M('SUBTRACT',rr,1.42)),0.115)
    def bar(cx,cz,w,h):
        global mark
        mark=M('MAXIMUM',mark,both(lt(ab(M('SUBTRACT',dx,cx)),w/2),lt(ab(M('SUBTRACT',dz,cz)),h/2)))
    bar(0,-0.115,4.5,0.23); px=4.9; bar(px,-0.75,0.21,3.0)
    for cz in (0.64,0.06,-0.62,-1.22,-2.14): bar(px+0.85,cz,1.7,0.21)
    for cz in (0.64,0.06): bar(px-0.85,cz,1.7,0.21)
    mark=both(mark,both(lt(Y,0),lt(noi(2.6,9,0.72,off=17),0.625))); col=n.mix(mark,col,tone(d,(0.60,0.61,0.57),(0.70,0.71,0.67),(0.76,0.77,0.73)))
rough=M('ADD',0.34,M('MULTIPLY',d,0.12)); h=M('ADD',M('MULTIPLY',weld,0.6),M('ADD',M('MULTIPLY',noi(24,3),0.04),M('MULTIPLY',noi(2.2,8,0.7),0.16)))
if view=='along':
    # the belt of weed and slime between last month's water and today's
    edge=M('ADD',Z,M('MULTIPLY',M('SUBTRACT',noi(1.6,6,0.7),0.5),0.22)); belt=M('LESS_THAN',edge,old)
    drip=noi(2.6,7,0.66,(3,3,0.12),31); weed=M('MULTIPLY',belt,M('ADD',0.52,M('MULTIPLY',M('SUBTRACT',drip,0.42),1.9)),True)
    col=n.mix(weed,col,n.ramp(noi(3.5,8,0.7,(1,1,0.35),9),[(0.3,(0.008,0.014,0.010)),(0.55,(0.026,0.040,0.018)),(0.78,(0.10,0.105,0.05))]).outputs[0])
    lip=M('SUBTRACT',1,M('DIVIDE',M('ABSOLUTE',M('SUBTRACT',edge,old)),0.05),True); col=n.mix(M('MULTIPLY',lip,0.55),col,(0.62,0.62,0.52))
    wet=M('SUBTRACT',1,M('DIVIDE',M('SUBTRACT',Z,sea),0.55),True); col=n.mix(M('MULTIPLY',wet,0.6),col,(0.004,0.008,0.008))
    rough=M('SUBTRACT',rough,M('MULTIPLY',wet,0.25)); h=M('ADD',h,M('MULTIPLY',weed,M('MULTIPLY',noi(9,6,0.75),0.5)))
b=n.a('Bump',{'Height':h,'Strength':0.7,'Distance':0.06})
p=n.a('BsdfPrincipled',{'Base Color':col,'Roughness':rough,'Normal':b.outputs[0],'Specular IOR Level':0.30}); n.l(p.outputs[0],n.out.inputs[0])
hull=mesh('hull',verts,faces,n.m,True)
def plain(name,c,r=0.45,metal=0):
    q=N(name); a=q.a('BsdfPrincipled',{'Base Color':(*c,1),'Roughness':r,'Metallic':metal}); q.l(a.outputs[0],q.out.inputs[0]); return q.m
def box(c,s,mat,rot=(0,0,0)):
    x,y,z=[t/2 for t in s]; v=[(i,j,k) for i in(-x,x) for j in(-y,y) for k in(-z,z)]
    o=mesh('b',v,[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)],mat); o.location=c; o.rotation_euler=rot
    m=o.modifiers.new('b','BEVEL'); m.width=min(s)*0.12; m.segments=2; return o
# the bulb, faired into the forefoot
bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=64,location=(-1.4,0,3.7)); bulb=bpy.context.object; bulb.scale=(6.6,2.05,2.75); bulb.data.materials.append(n.m)
for q in bulb.data.polygons: q.use_smooth=True
iron=plain('iron',(0.018,0.020,0.024),0.55)
box((-L/2-16,0,14.4),(L-28,14.0,0.2),iron)                            # deck
for s in (-1,1):                                                      # anchors, housed
    z=14.0; x=-5.6; y=s*(half(x,z)+0.10); e=0.02; nx,nz=(half(x-e,z)-half(x+e,z))/(2*e),(half(x,z+e)-half(x,z-e))/(2*e)
    nrm=Vector((nx,s,-nz)).normalized(); q=nrm.to_track_quat('Y','Z').to_euler()
    root=bpy.data.objects.new('a',None); bpy.context.collection.objects.link(root); root.location=(x,y,z); root.rotation_euler=q
    for c,d2,r in (((0,0,0.9),(0.36,0.36,2.4),(0,0,0)),((0,0.04,-0.4),(2.1,0.6,0.62),(0,0,0)),((-0.9,0.1,0.45),(0.5,0.4,1.8),(0,0.2,0)),((0.9,0.1,0.45),(0.5,0.4,1.8),(0,-0.2,0))):
        o=box(c,d2,iron,r); o.parent=root
    bpy.ops.mesh.primitive_torus_add(major_radius=0.72,minor_radius=0.2,location=(0,0,2.1),rotation=(math.pi/2,0,0)); o=bpy.context.object; o.data.materials.append(n.m); o.parent=root
s=bpy.context.scene
if view=='bow':
    bg((0.62,0.74,0.82),0.55); sunv((0.50,-0.74,0.40),5.4,0.03,(1,0.86,0.70)); area((30,30,14),(0,0,9),10,2500,(0.75,0.88,1))
    c=ortho(960/24.0*1.0*1.125,(80,0,0),(math.pi/2,0,math.pi/2)); c.data.ortho_scale=1080/34; c.location=(80,0,8+(690-540)/34)   # 34 px a metre; z = 8 lies on y = 690
else:
    # sea: calm, long swell under small ripples
    q=N('sea'); ps=q.a('NewGeometry').outputs['Position']
    def rn(scale,st,det=4):
        m=q.a('Mapping',{'Vector':ps}); m.inputs['Scale'].default_value=st; return q.a('TexNoise',{'Vector':m.outputs[0],'Scale':scale,'Detail':det,'Roughness':0.55}).outputs[0]
    hh=q.math('ADD',q.math('MULTIPLY',rn(0.16,(1,1.6,1)),1.6),q.math('ADD',q.math('MULTIPLY',rn(0.7,(1,1.8,1)),0.42),q.math('MULTIPLY',rn(3.2,(1,1.5,1)),0.07)))
    bm=q.a('Bump',{'Height':hh,'Strength':0.55,'Distance':0.8})
    a=q.a('BsdfPrincipled',{'Base Color':(0.006,0.030,0.036,1),'Roughness':0.05,'IOR':1.333,'Normal':bm.outputs[0]}); q.l(a.outputs[0],q.out.inputs[0])
    mesh('sea',[(-900,-1500,sea),(2500,-1500,sea),(2500,1500,sea),(-900,1500,sea)],[(0,1,2,3)],q.m)
    # dawn haze
    t=s.world.node_tree; g=t.nodes.new('ShaderNodeTexCoord'); sx=t.nodes.new('ShaderNodeSeparateXYZ'); r=t.nodes.new('ShaderNodeValToRGB'); bgn=t.nodes.new('ShaderNodeBackground'); [t.nodes.remove(o) for o in list(t.nodes) if o.type in('OUTPUT_WORLD','BACKGROUND') and o!=bgn]; wo=t.nodes.new('ShaderNodeOutputWorld')
    t.links.new(g.outputs['Generated'],sx.inputs[0]); t.links.new(sx.outputs[2],r.inputs[0]); t.links.new(r.outputs[0],bgn.inputs[0]); t.links.new(bgn.outputs[0],wo.inputs[0]); bgn.inputs[1].default_value=1.0
    e=r.color_ramp.elements; e[0].position=0; e[0].color=(0.92,0.66,0.47,1); e[1].position=0.62; e[1].color=(0.17,0.29,0.42,1)
    for pq,cq in ((0.05,(0.95,0.74,0.56,1)),(0.18,(0.62,0.66,0.66,1))): o=e.new(pq); o.color=cq
    sunv((-0.80,-0.46,0.24),5.2,0.02,(1,0.76,0.54))
    c=persp((-75.5,-20.5,sea+2.2),(-14,-5.0,9.3),27)
render(out)
