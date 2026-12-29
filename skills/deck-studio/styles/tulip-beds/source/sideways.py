"""The one time we stand in the ditch and look sideways: a plant in flower, a topped plant, two bulbs.
   bl.sh sideways.py OUTDIR [flowering topped bulb bulb-2]     1 unit = half the width of a flower"""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from plants import *
out=argv[0]; want=argv[1:]
def look(name,w,h,ppu,make,cz):
    if want and name not in want: return
    stage(w,h,160,exposure=.55,sky=.75,power=3.6,earth=(.20,.17,.15,1)); [bpy.data.objects.remove(o) for o in list(bpy.data.objects) if o.type=='LIGHT']; sunv((-.62,-.55,.62),4.0,.03,(1,.92,.80)); area((5,-9,3),(0,0,cz),6,260,(.75,.86,1))
    make(); c=ortho(max(w,h)/ppu,(0,-40,cz),(math.pi/2,0,0)); render(f'{out}/{name}.png'); print('ok',name)
def stem(H,bend,cut):
    v=[];f=[];u=[]; n=20;m=18; g=leaf_mat('stem',(.17,.31,.12),.05)
    for i in range(n+1):
        t=i/n; x=bend*math.sin(t*1.5); r=.115-.012*t
        for j in range(m): a=j*2*math.pi/m; v.append((x+r*math.cos(a),r*math.sin(a),H*t)); u.append((0,t))
    for i in range(n):
        for j in range(m): f.append((i*m+j,i*m+(j+1)%m,(i+1)*m+(j+1)%m,(i+1)*m+j))
    build('stem',v,f,u,[g]); x=bend*math.sin(1.5)
    if cut:
        bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=.112,depth=.03,location=(x,0,H),rotation=(.35,.1,0)); bpy.context.object.data.materials.append(plain('end',(.66,.78,.40),.35))
    return x
def leaves3(seed):
    rnd=random.Random(seed); v=[];f=[];u=[]
    for a,L,W,l,d in((math.pi*1.06,4.4,.62,82,28),(-.16,3.9,.56,80,8),(math.pi*1.42,3.0,.46,78,45)): leaf(v,f,u,a,L,W,math.radians(l),math.radians(d),rnd,.07,.05,36)
    o=build('lv',v,f,u,[leaf_mat('lv',(.085,.21,.085),.05)]); s=o.modifiers.new('s','SUBSURF'); s.render_levels=2
def flowering():
    leaves3(3); H=4.35; x=stem(H,.22,False); o=flower('fl',petal_mat('red',COL['red']),plain('s',(.02,.01,.02)),plain('p',(.45,.46,.12)),4,.40,1.0,40,24); o.location=(x,0,H-.03); o.rotation_euler=(.10,.10,.5); s=o.modifiers.new('s','SUBSURF'); s.render_levels=1
def topped(): leaves3(8); stem(3.6,-.12,True)
def onebulb(seed,turn): o=bulb('b',skin_mat(),seed,90,120); o.scale=(.95,.95,1.0); o.rotation_euler=(0,0,turn)
look('flowering',620,760,116,flowering,2.95); look('topped',620,560,116,topped,2.1); look('bulb',440,520,200,lambda:onebulb(6,1.2),1.17); look('bulb-2',300,360,137,lambda:onebulb(9,.6),1.17)
