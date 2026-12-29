"""One painted steel plate, 1920 x 1080, square on. The steel (seams, dents, light) is the same for every paint,
so two paints can be cropped against each other at any height and the seams still run through.
  plate.py OUT.png SAMPLES SCALE navy|red|white [close]
close: a nearer look with one weld down the middle and one across"""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise
out,S,sc,paint=argv[0],int(argv[1]),float(argv[2]),argv[3]
PAINT=dict( # three tones of the paint, salt, rust run, how much rust shows
 navy =([(0.0045,0.011,0.028),(0.0065,0.018,0.043),(0.012,0.030,0.058)],(0.30,0.35,0.39),(0.19,0.060,0.020),1.0),
 red  =([(0.235,0.012,0.007),(0.355,0.018,0.009),(0.43,0.038,0.018)],(0.55,0.30,0.25),(0.10,0.020,0.010),0.8),
 white=([(0.60,0.615,0.59),(0.70,0.715,0.69),(0.76,0.77,0.745)],(0.50,0.52,0.50),(0.50,0.25,0.11),0.8))
tones,salt,rust,wear=PAINT[paint]
reset(int(1920*sc),int(1080*sc),S,view='AgX',look='AgX - Medium High Contrast')
# the shell: frames every 2.34 units push the plate out, the panels between them sag
nx,nz=480,270; v=[];f=[]
for k in range(nz+1):
    for i in range(nx+1):
        x=(i/nx-0.5)*20.4; z=(k/nz-0.5)*11.6
        d=0.10*(0.5+0.5*math.cos(2*math.pi*(x+0.35)/2.34))**3+0.05*(0.5+0.5*math.cos(2*math.pi*(z+0.7)/3.1))**4
        d+=0.16*noise.noise(Vector((x*0.33,z*0.45,4)))+0.045*noise.noise(Vector((x*0.9,z*0.8,9)))
        v.append((x,-d,z))
for k in range(nz):
    for i in range(nx): a=k*(nx+1)+i; f.append((a,a+1,a+nx+2,a+nx+1))
n=N('paint'); pos=n.a('NewGeometry').outputs['Position']; sp=n.a('SeparateXYZ',{'Vector':pos}); x,z=sp.outputs[0],sp.outputs[2]
def noi(scale,detail=6,rough=0.6,stretch=(1,1,1),off=0):
    m=n.a('Mapping',{'Vector':pos}); m.inputs['Scale'].default_value=stretch; m.inputs['Location'].default_value=(off,0,off*1.7)
    return n.a('TexNoise',{'Vector':m.outputs[0],'Scale':scale,'Detail':detail,'Roughness':rough}).outputs[0]
M=n.math
wob=M('MULTIPLY',M('SUBTRACT',noi(9,3),0.5),0.04)
def line(coord,at,w): return M('SUBTRACT',1,M('DIVIDE',M('ABSOLUTE',M('SUBTRACT',M('ADD',coord,wob),at)),w),True)
zu=M('GREATER_THAN',z,2.35)
seam=M('MAXIMUM',line(z,2.35,0.055),line(z,-2.9,0.055))
butt=M('MULTIPLY',M('MAXIMUM',line(x,-4.55,0.05),line(x,7.6,0.05)),zu)
butt=M('MAXIMUM',butt,M('MULTIPLY',M('MAXIMUM',line(x,3.9,0.05),line(x,-8.4,0.05)),M('SUBTRACT',1,zu))); weld=M('MAXIMUM',seam,butt)
col=n.ramp(noi(1.4,8,0.66),list(zip((0.3,0.53,0.75),tones))).outputs[0]
stre=M('POWER',noi(2.2,7,0.62,(2.6,1,0.16),5),5.5); col=n.mix(M('MULTIPLY',stre,0.62,True),col,salt)
run=M('MULTIPLY',M('GREATER_THAN',noi(3.4,5,0.62,(2.4,1,0.09),11),0.675),noi(5,6)); col=n.mix(M('MULTIPLY',run,0.6*wear),col,rust)
# rust starts at the welds and creeps out under the paint; a few chips elsewhere
chipn=noi(7,9,0.72,off=8); near=M('MULTIPLY',weld,0.15*wear); s=M('ADD',chipn,near)
chip=M('GREATER_THAN',s,0.725); halo=M('MULTIPLY',M('SUBTRACT',s,0.62),7,True)
col=n.mix(M('MULTIPLY',halo,0.5*wear),col,rust)
col=n.mix(chip,col,n.ramp(noi(26,6),[(0.3,(0.045,0.014,0.008)),(0.7,(0.23,0.075,0.022))]).outputs[0])
sc1=M('MULTIPLY',M('GREATER_THAN',noi(3,8,0.7,(0.10,1,3.6),21),0.685),0.38); col=n.mix(sc1,col,salt)
h=M('ADD',M('MULTIPLY',weld,0.9),M('ADD',M('MULTIPLY',noi(60,3),0.05),M('MULTIPLY',noi(5,8,0.7),0.2)))
h=M('SUBTRACT',h,M('MULTIPLY',halo,0.22))
b=n.a('Bump',{'Height':h,'Strength':0.7,'Distance':0.055})
p=n.a('BsdfPrincipled',{'Base Color':col,'Roughness':M('ADD',M('MULTIPLY',halo,0.35),0.38),'Normal':b.outputs[0],'Specular IOR Level':0.42}); n.l(p.outputs[0],n.out.inputs[0])
mesh('shell',v,f,n.m,True)
k=0.8 if paint=='white' else 1
if paint=='white': bpy.context.scene.view_settings.exposure=0.62; bpy.context.scene.view_settings.look='AgX - Base Contrast'
bg((0.45,0.6,0.8),0.55*k)
sunv((-0.62,-0.42,0.66),4.6*k,0.02,(1,0.93,0.82))
area((-14,-16,9),(0,0,1),9,2600*k,(1,0.95,0.88),3)
c=persp((0,-40,0),(0,0,0)); c.data.type='ORTHO'; c.data.ortho_scale=19.2
if 'close' in argv: c.data.ortho_scale=19.2/1.7; c.location=(3.9,-40,-2.9+(676-540)/170)
render(out)
