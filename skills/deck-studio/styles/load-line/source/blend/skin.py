"""The top of the sea where it meets the plate, seen from just above, cut out.  skin.py OUT.png SAMPLES SCALE
19.2 units across = 1920 px; the water touches the steel along the middle of the picture."""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise
out,S,sc=argv[0],int(argv[1]),float(argv[2])
reset(int(1920*sc),int(200*sc),S,view='AgX',look='AgX - Medium High Contrast',film=True)
E=math.radians(9.5); D=2.0; nx,ny=1300,150; v=[];f=[]
def wave(x,y):
    q=lambda sx,sy,o:noise.noise(Vector((x*sx,y*sy,o)))
    return 0.06*q(.42,.5,1)+0.05*q(1.1,1.6,2)+0.040*q(2.3,4.2,3)+0.016*q(6,11,4)+0.02*math.exp(y/0.10)
for j in range(ny+1):
    for i in range(nx+1):
        x=(i/nx-.5)*20; y=-D*j/ny; v.append((x,y,wave(x,y)))
for j in range(ny):
    for i in range(nx): a=j*(nx+1)+i; f.append((a,a+nx+1,a+nx+2,a+1))
n=N('sea'); p=n.a('BsdfPrincipled',{'Base Color':(0.004,0.030,0.038,1),'Roughness':0.10,'IOR':1.333}); n.l(p.outputs[0],n.out.inputs[0])
mesh('sea',v,f,n.m,True)
w=N('steel'); q=w.a('BsdfPrincipled',{'Base Color':(0.05,0.035,0.04,1),'Roughness':0.5}); w.l(q.outputs[0],w.out.inputs[0])
h=mesh('steel',[(-14,0.02,-.4),(14,0.02,-.4),(14,0.02,.42),(-14,0.02,.42)],[(0,1,2,3)],w.m); h.visible_camera=False
bg((0.50,0.70,0.78),0.75); sunv((-0.5,-0.35,0.7),1.2,0.12,(1,0.93,0.82)); area((0,3.5,3.0),(0,-1,0),60,1500,(0.90,1,1),1.6)
c=ortho(19.2,(0,-20*math.cos(E),20*math.sin(E)),(math.pi/2-E,0,0))
render(out)
