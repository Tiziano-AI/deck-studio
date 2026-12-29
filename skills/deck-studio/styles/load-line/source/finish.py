"""Everything after the renders: grades, the sea's edge, the worn-paint overlays, the cut-outs.  finish.py TEXDIR IMAGESDIR"""
import sys,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, gaussian_filter1d as G1
T,O=sys.argv[1:]
load=lambda n:np.asarray(Image.open(f'{T}/{n}.png').convert('RGBA')).astype(float)/255
def save(a,n,q,aq=80): Image.fromarray((np.clip(a,0,1)*255+.5).astype('uint8')).save(f'{O}/{n}.webp',quality=q,alpha_quality=aq,method=6)
def noise(h,w,sy,sx,seed): n=G(np.random.default_rng(seed).standard_normal((h,w)),(sy,sx),mode='wrap'); return (n-n.mean())/n.std()
plate={}
# plates. The brightest glare is held down so white lettering stays readable anywhere on the navy and the red
for n,top in (('navy',.34),('red',.80)):
    a=load('p-'+n)[...,:3]; l=a.max(-1,keepdims=True); base=np.median(l); k=np.where(l>base,(base+(top-base)*np.tanh((l-base)/(top-base)*.8))/l,1); plate[n]=a*k; save(a*k,'plate-'+n,dict(navy=80,red=72)[n])
for f,n in (('p-white','plate-white'),('p-close','plate-white-close')):
    w=load(f)[...,:3]; w=(w-.10)/(np.percentile(w,97)-.10)*.955; save(w*np.array([1.0,.998,.975]),n,80)
save(load('s-along')[...,:3],'riding-high',88)
for n in ('navy','red'): save(load('s-bow-'+n),'bow-'+n,80,85)
# the sea's edge: the water touches the steel at y = 40 of this 1920 x 300 strip
s=load('skin'); H,Wd=300,1920; o=np.zeros((H,Wd,4)); sk=s[60:200]; o[:140]=sk
al=o[...,3]; yy=np.arange(H)[:,None]
top=np.argmax(al>.5,0).astype(float); bot=H-1-np.argmax(al[::-1]>.5,0).astype(float); top,bot=G1(top,1.2),G1(bot,1.2)
rgb=o[...,:3]; rgb=np.where(al[...,None]>0,rgb/np.maximum(al[...,None],1e-3),0)
t=(yy-top)/np.maximum(bot-top,1); inside=np.clip(np.minimum(yy-top+.5,bot-yy+.5),0,1)
# the render gives the ripples; their brightness is ranked and run through a ramp of sea colours, dark at the steel, clearer towards us
l=G(rgb.mean(-1),(.55,2.2)); m=inside>.5; k=np.searchsorted(np.sort(l[m]),l)/m.sum(); k=np.clip(.62*k+.30*t+.05*noise(H,Wd,1.5,70,4),0,1)
ramp=np.array([(.012,.070,.090),(.022,.150,.170),(.045,.270,.285),(.14,.42,.42),(.56,.76,.74)]); at=[0,.34,.66,.86,1]
rgb=np.dstack([np.interp(k,at,ramp[:,c]) for c in range(3)])
rgb+=np.exp(-((yy-top-1.2)/1.1)**2)[...,None]*np.clip(.36+.16*noise(1,Wd,.1,9,5),.1,.6)[...,None]*np.array([.85,1,1])      # a thin line of light on the steel
rgb+=np.exp(-((bot-yy-1.0)/1.2)**2)[...,None]*np.clip(.46+.22*noise(1,Wd,.1,24,6),.08,.9)[...,None]*np.array([.80,1,.98])  # and along the near lip
d=yy-bot; glow=np.clip(.19+.05*noise(1,Wd,.1,70,8)+.03*noise(1,Wd,.1,24,9),0,.4)*np.exp(-np.clip(d,0,None)/62)*np.clip(d+.5,0,1)  # light just under the surface, no web
glow*=np.clip((H-yy)/60,0,1)
A=np.maximum(inside,glow); C=np.where(inside[...,None]>.02,rgb,np.array([.42,.74,.72]))
save(np.dstack([C,A]),'sea-edge',82,90)
# worn paint: flecks cut from the plate itself, so they show only where lettering lies beneath. Same size and place as the plate
P=plate['navy'].shape[:2]; r=noise(*P,3.2,2.1,21)*.62+noise(*P,1.1,.8,22)*.42+noise(*P,16,9,23)*.5+noise(*P,60,110,24)*.45
a=np.clip((r-1.74)*5,0,1); a=np.maximum(a,np.clip((noise(*P,.8,26,25)-2.75)*4,0,1)*.9)
for n in ('navy','red'): save(np.dstack([plate[n],a]),'wear-'+n,30,60)
