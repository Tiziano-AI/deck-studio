"""Tulip parts as meshes: flower, leaves, cut stem, petal, bulb, grass. Shared by every render."""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
SUN=(-0.66,0.52,0.60)          # light always comes from the upper left of the slide
COL=dict(red=(0.62,0.006,0.008),orange=(0.90,0.17,0.008),yellow=(1.0,0.66,0.004),pink=(0.84,0.17,0.27),
         crimson=(0.42,0.004,0.12),white=(0.84,0.80,0.68),night=(0.075,0.008,0.055))
HEART=dict(orange=((0.60,0.42,0.02),(0.95,0.45,0.01)),yellow=((0.45,0.42,0.02),(1.0,0.60,0.01)),pink=((0.80,0.74,0.50),(0.90,0.62,0.58)),
           crimson=((0.55,0.52,0.62),(0.50,0.10,0.28)),white=((0.62,0.60,0.14),(0.84,0.78,0.42)),night=((0.01,0.008,0.02),(0.03,0.005,0.03)))   # blotch, ring; the rest are black with a yellow ring
def surf(rows,uv,v,f,u):
    b=len(v); w=len(rows[0])
    for r in rows: v.extend(r)
    for r in uv: u.extend(r)
    for i in range(len(rows)-1):
        for j in range(w-1): a=b+i*w+j; f.append((a,a+1,a+w+1,a+w))
def build(name,v,f,u,mats,mi=None):
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); l=me.uv_layers.new(name='st')
    for p in me.polygons:
        for li in p.loop_indices: l.data[li].uv=u[me.loops[li].vertex_index]
    for m in mats: me.materials.append(m)
    if mi: me.polygons.foreach_set('material_index',mi)
    me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.update()
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def petal_mat(name,c,heart=None):
    """satin petal: streaks run base to tip, lighter at the rim, a heart at the base; light comes through it"""
    n=N(name); uv=n.a('UVMap',uv_map='st').outputs[0]; sx=n.a('SeparateXYZ',{0:uv}); s,t=sx.outputs[0],sx.outputs[1]
    st=n.a('TexNoise',{'Vector':n.a('Mapping',{'Vector':uv,'Scale':(16,1.1,1)}).outputs[0],'Scale':1.0,'Detail':4,'Roughness':0.6}).outputs[0]
    r=n.a('ObjectInfo').outputs['Random']
    k=n.math('ADD',n.math('MULTIPLY',st,0.75),n.math('ADD',0.52,n.math('MULTIPLY',r,0.28)))
    body=n.mix(1.0,(*c,1),n.a('CombineColor',{0:k,1:k,2:k}).outputs[0],'MULTIPLY')
    rim=n.ramp(n.math('ABSOLUTE',s),[(0.55,(0,0,0)),(1.0,(1,1,1))]).outputs[0]
    lite=tuple(min(1,x*1.15+0.10*(1 if max(c)>.2 else .25)) for x in c)
    body=n.mix(n.math('MULTIPLY',rim,0.45),body,lite)
    heart=heart or HEART.get(name,((0.012,0.010,0.02),(0.75,0.50,0.02)))
    h=n.ramp(n.math('ADD',t,n.math('MULTIPLY',st,0.10)),[(0.20,(1,1,1)),(0.27,(0,0,0))]).outputs[0]; h2=n.ramp(n.math('ADD',t,n.math('MULTIPLY',st,0.10)),[(0.27,(1,1,1)),(0.36,(0,0,0))]).outputs[0]
    body=n.mix(h,n.mix(h2,body,heart[1]),heart[0])
    p=n.a('BsdfPrincipled',{'Base Color':body,'Roughness':0.42,'Specular IOR Level':0.35,'Sheen Weight':0.25}); tr=n.a('BsdfTranslucent',{'Color':body}); m=n.a('MixShader',{0:0.42})
    n.l(p.outputs[0],m.inputs[1]); n.l(tr.outputs[0],m.inputs[2]); n.l(m.outputs[0],n.out.inputs[0]); return n.m
def leaf_mat(name,c,spread=0.3):
    n=N(name); r=n.a('ObjectInfo').outputs['Random']; uv=n.a('UVMap',uv_map='st').outputs[0]
    st=n.a('TexNoise',{'Vector':n.a('Mapping',{'Vector':uv,'Scale':(14,0.8,1)}).outputs[0],'Scale':1.0,'Detail':3}).outputs[0]
    k=n.math('ADD',n.math('MULTIPLY',r,spread*2),n.math('ADD',0.62-spread,n.math('MULTIPLY',st,0.7)))
    b=n.mix(1.0,(*c,1),n.a('CombineColor',{0:k,1:k,2:k}).outputs[0],'MULTIPLY')
    p=n.a('BsdfPrincipled',{'Base Color':b,'Roughness':0.45,'Specular IOR Level':0.4}); tr=n.a('BsdfTranslucent',{'Color':b}); m=n.a('MixShader',{0:0.3})
    n.l(p.outputs[0],m.inputs[1]); n.l(tr.outputs[0],m.inputs[2]); n.l(m.outputs[0],n.out.inputs[0]); return n.m
def plain(name,c,rough=0.6,metal=0.0,bump=0):
    n=N(name); p=n.a('BsdfPrincipled',{'Base Color':(*c,1),'Roughness':rough,'Metallic':metal}); n.l(p.outputs[0],n.out.inputs[0]); return n.m
def flower(name,mat,stam,pist,seed,openness=0.5,R=1.0,nt=26,ns=12):
    """three outer and three inner tepals; openness 0 shut, 0.5 cup, 1 star. Width about 2R, base at the origin."""
    rnd=random.Random(seed); v=[];f=[];u=[];mi=[]
    for k in range(6):
        inner=k%2; a=k*math.pi/3+rnd.uniform(-.09,.09); L=R*(1.72 if inner else 1.80)*rnd.uniform(.95,1.05); o=openness+rnd.uniform(-.07,.09)
        end=math.radians(128-78*o); W=R*(0.80 if inner else 0.74); rr=0.05*R; z=0.0; rows=[]; uv=[]; curl=rnd.uniform(-.02,.10)*R*min(1,max(0,(o-.35)/.2))-0.05*R*max(0,.5-o)*2
        for i in range(nt+1):
            t=i/nt; ph=math.radians(2)+(end-math.radians(2))*min(1,t/0.62)**0.9
            if i: rr+=L/nt*math.cos(ph); z+=L/nt*math.sin(ph)
            w=W*(min(1,t/0.55)**0.62)*max(0.0,1-max(0,(t-0.5)/0.5)**2.3)**0.62+0.02*R*(1-t)
            rho=max(rr*(1.0 if inner else 1.06),0.34*R); row=[]; ur=[]        # the petal wraps round the cup
            for j in range(ns+1):
                s=2*j/ns-1; al=max(-1.9,min(1.9,s*w/rho)); wob=0.016*R*math.sin(9*s+k*2+5*t)*t
                rad=rr-rho+rho*math.cos(al)+curl*t*t*s*s+wob+(0.0 if inner else 0.05*R*min(1,t*3))-0.03*R*math.exp(-(s*5)**2)*math.sin(math.pi*t); q=rho*math.sin(al)
                row.append((rad*math.cos(a)-q*math.sin(a),rad*math.sin(a)+q*math.cos(a),z+0.02*R*s*s*t)); ur.append((s,t))
            rows.append(row); uv.append(ur)
        n0=len(f); surf(rows,uv,v,f,u); mi+=[0]*(len(f)-n0)
    def rod(x0,y0,x1,y1,z0,z1,r,m,n=6):
        b=len(v)
        for x,y,z in((x0,y0,z0),(x1,y1,z1)):
            for i in range(n): v.append((x+r*math.cos(i*2*math.pi/n),y+r*math.sin(i*2*math.pi/n),z)); u.append((0,0))
        for i in range(n): f.append((b+i,b+(i+1)%n,b+n+(i+1)%n,b+n+i)); mi.append(m)
        f.append(tuple(range(b+n,b+2*n))); mi.append(m)
    for k in range(6):
        a=k*math.pi/3+.5; rod(.13*R*math.cos(a),.13*R*math.sin(a),.30*R*math.cos(a),.30*R*math.sin(a),.05*R,.78*R,.052*R,1)
    rod(0,0,0,0,0,.72*R,.10*R,2); rod(0,0,0,0,.72*R,.80*R,.17*R,2)
    return build(name,v,f,u,[mat,stam,pist],mi)
def leaf(v,f,u,a,L,W,lift,droop,rnd,r0=0.0,z0=0.0,nt=16):
    """a broad folded tulip leaf that rises from the stem and arches over"""
    rows=[];uv=[]; r=r0; z=z0; tw=rnd.uniform(-.5,.5)
    for i in range(nt+1):
        t=i/nt; ph=lift+(droop-lift)*t**1.3
        if i: r+=L/nt*math.cos(ph); z+=L/nt*math.sin(ph)
        w=W*math.sin(math.pi*min(1,(0.10+0.90*t))**0.80)**0.9*(1-t**14)+0.0015; aa=a+tw*t*0.5; row=[];ur=[]
        for j in range(7):
            s=j/3-1; q=s*w; row.append((r*math.cos(aa)-q*math.sin(aa),r*math.sin(aa)+q*math.cos(aa),z+abs(s)**1.4*w*0.55+0.05*w*math.sin(8*t+3*s))); ur.append((s,t))
        rows.append(row);uv.append(ur)
    surf(rows,uv,v,f,u)
def rosette(name,mat,seed,n=4,L=2.6,W=0.42,cut=None):
    """leaves from above; with cut, the pale end of a topped stem stands in the middle"""
    rnd=random.Random(seed); v=[];f=[];u=[]
    for k in range(n): leaf(v,f,u,k*2.4+rnd.uniform(0,.8),L*rnd.uniform(.75,1.1),W*rnd.uniform(.85,1.2),math.radians(rnd.uniform(48,72)),math.radians(rnd.uniform(-35,5)),rnd)
    mats=[mat]; mi=[0]*len(f)
    if cut:
        b=len(v); m=10; H=rnd.uniform(2.0,2.3); dx,dy=rnd.uniform(-.2,.2),rnd.uniform(-.2,.2); mats+=[cut[0],cut[1]]
        for z,r,k in((0,.13,0),(H,.15,1),(H,.10,1),(H-.02,0.001,1)):
            for i in range(m): v.append((dx*k+r*math.cos(i*2*math.pi/m),dy*k+r*math.sin(i*2*math.pi/m),z)); u.append((0,0))
        for q in range(3):
            for i in range(m): f.append((b+q*m+i,b+q*m+(i+1)%m,b+(q+1)*m+(i+1)%m,b+(q+1)*m+i)); mi.append(1 if q==0 else 2)
    return build(name,v,f,u,mats,mi)
def petal(name,mat,seed):
    rnd=random.Random(seed); v=[];f=[];u=[]; rows=[];uv=[]; c=rnd.uniform(.25,.7)
    for i in range(11):
        t=i/10; w=.42*(min(1,t/.55)**.6)*max(0,1-max(0,(t-.5)/.5)**2.3)**.6+.02
        rows.append([(1.5*(t-.5),s/4*w,c*((t-.5)**2)*1.6+c*.5*(s/4)**2) for s in range(-4,5)]); uv.append([(s/4,t) for s in range(-4,5)])
    surf(rows,uv,v,f,u); return build(name,v,f,u,[mat])
def skin_mat():
    """papery chestnut skin of a tulip bulb: lengthwise veins, a shine, pale flesh where it has split"""
    n=N('skin'); uv=n.a('UVMap',uv_map='st').outputs[0]; r=n.a('ObjectInfo').outputs['Random']; off=n.a('CombineXYZ',{0:n.math('MULTIPLY',r,40)}).outputs[0]
    vec=n.a('VectorMath',{0:uv,1:off},operation='ADD').outputs[0]
    v1=n.a('TexNoise',{'Vector':n.a('Mapping',{'Vector':vec,'Scale':(30,1.6,1)}).outputs[0],'Scale':1,'Detail':5,'Roughness':0.65}).outputs[0]
    v2=n.a('TexNoise',{'Vector':n.a('Mapping',{'Vector':vec,'Scale':(4,1.2,1)}).outputs[0],'Scale':1,'Detail':4}).outputs[0]
    c=n.ramp(v1,[(0.28,(0.055,0.017,0.007)),(0.50,(0.20,0.062,0.018)),(0.72,(0.44,0.175,0.060))]).outputs[0]
    pale=n.ramp(n.math('ADD',v2,n.math('MULTIPLY',v1,0.12)),[(0.63,(0,0,0)),(0.65,(1,1,1))]).outputs[0]; c=n.mix(pale,c,(0.74,0.58,0.36))
    bm=n.a('Bump',{'Height':v1,'Strength':0.35,'Distance':0.03}); p=n.a('BsdfPrincipled',{'Base Color':c,'Roughness':0.42,'Specular IOR Level':0.4,'Normal':bm.outputs[0],'Coat Weight':0.12,'Coat Roughness':0.3})
    n.l(p.outputs[0],n.out.inputs[0]); return n.m
def bulb(name,mat,seed,nt=40,ns=48):
    """teardrop, one side flatter, a pointed nose and a root plate; width 2, long axis z, base at z=0"""
    rnd=random.Random(seed); v=[];f=[];u=[]; rows=[];uv=[]; flat=rnd.uniform(.78,.93); asym=rnd.uniform(-.14,.14); H=rnd.uniform(2.1,2.45); ph=rnd.uniform(0,6)
    P=[(0,.30),(.03,.52),(.10,.80),(.20,.96),(.32,1.0),(.46,.92),(.60,.73),(.73,.48),(.85,.25),(.94,.11),(1,.035)]
    def prof(x):
        k=max(i for i in range(len(P)-1) if P[i][0]<=x); g=lambda i:P[max(0,min(len(P)-1,i))]; (x0,y0),(x1,y1)=g(k),g(k+1); h=x1-x0; q=(x-x0)/h
        m0=(y1-g(k-1)[1])/(x1-g(k-1)[0]); m1=(g(k+2)[1]-y0)/(g(k+2)[0]-x0); return y0*(1+2*q)*(1-q)**2+y1*q*q*(3-2*q)+h*(m0*q*(1-q)**2-m1*q*q*(1-q))
    for i in range(nt+1):
        x=t=i/nt; r=prof(x); row=[];ur=[]
        for j in range(ns+1):
            a=2*math.pi*j/ns; rr=r*(1+0.018*math.sin(5*a+ph)+0.03*math.sin(2*a+ph))
            row.append((rr*math.cos(a)+asym*x*x,rr*math.sin(a)*flat,H*x)); ur.append((j/ns,t))
        rows.append(row);uv.append(ur)
    surf(rows,uv,v,f,u); return build(name,v,f,u,[mat])
def tuft(name,mat,seed):
    rnd=random.Random(seed); v=[];f=[];u=[]
    for k in range(16):
        a=rnd.uniform(0,6.28); ox,oy=rnd.gauss(0,.3),rnd.gauss(0,.3); L=rnd.uniform(.9,2.0); b=len(v)
        for i in range(5):
            t=i/4; q=L*t*.8; z=1.2*math.sin(t*1.9); w=.055*(1-t*.9)
            for s in(-1,1): v.append((ox+q*math.cos(a)-s*w*math.sin(a),oy+q*math.sin(a)+s*w*math.cos(a),z)); u.append((s,t))
        for i in range(4): f.append((b+2*i,b+2*i+1,b+2*i+3,b+2*i+2))
    return build(name,v,f,u,[mat])
def stage(w,h,S,exposure=0.75,sky=0.55,power=4.6,film=True,earth=(.030,.022,.014,1)):
    reset(w,h,S,view='AgX',look='AgX - Medium High Contrast',film=film); bpy.context.scene.view_settings.exposure=exposure
    w=bpy.context.scene.world.node_tree; w.nodes.clear(); a=w.nodes.new; l=w.links.new      # sky above, dark earth below
    o=a('ShaderNodeOutputWorld'); b=a('ShaderNodeBackground'); g=a('ShaderNodeTexCoord'); x=a('ShaderNodeSeparateXYZ'); r=a('ShaderNodeValToRGB')
    r.color_ramp.elements[0].position=.46; r.color_ramp.elements[0].color=earth; r.color_ramp.elements[1].position=.54; r.color_ramp.elements[1].color=(.42,.58,.95,1)
    m=a('ShaderNodeMath'); m.operation='MULTIPLY_ADD'; m.inputs[1].default_value=.5; m.inputs[2].default_value=.5
    l(g.outputs['Generated'],x.inputs[0]); l(x.outputs[2],m.inputs[0]); l(m.outputs[0],r.inputs[0]); l(r.outputs[0],b.inputs[0]); b.inputs[1].default_value=sky; l(b.outputs[0],o.inputs[0]); sunv(SUN,power,0.012,(1,0.91,0.76))
