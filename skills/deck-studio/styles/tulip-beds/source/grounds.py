"""Quiet ground to put words on: soil, sand, water. Each tile repeats without a seam. Needs numpy and Pillow.
   python grounds.py OUTDIR"""
import sys,numpy as np
from PIL import Image
out=sys.argv[1]; H,W=540,960; fy=np.fft.fftfreq(H)[:,None]*H; fx=np.fft.fftfreq(W)[None,:]*W
def noise(seed,beta,lo=1,hi=9e9,stretch=(1,1),angle=0):
    """periodic noise whose strength falls with frequency; stretch and angle make it run one way"""
    r=np.random.default_rng(seed); c,s=np.cos(angle),np.sin(angle); u,v=(fx*c+fy*s*W/H*H/W)*stretch[0],(-fx*s+fy*c)*stretch[1]; k=np.hypot(u,v); a=np.where((k>=lo)&(k<=hi),1/np.maximum(k,1)**beta,0)
    n=np.fft.ifft2(np.fft.fft2(r.standard_normal((H,W)))*a).real; return (n-n.mean())/n.std()
def light(h,z,sun=(-.66,-.52,.60)):
    """how much light a surface of height h catches; the sun is at the upper left"""
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))/2; gy=(np.roll(h,-1,0)-np.roll(h,1,0))/2; n=np.dstack([-gx*z,-gy*z,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
    s=np.array(sun)/np.linalg.norm(sun); return np.clip(n@s,0,1)/s[2],n
def save(name,rgb,q): Image.fromarray(np.clip(rgb,0,255).astype('uint8')).save(f'{out}/{name}.jpg',quality=q,optimize=True,progressive=True)
# damp clay: clods, crumbs, and the faint lines of the harrow
h=noise(1,1.35)+.35*np.maximum(noise(2,.8,lo=20,hi=160),0)**1.5+.25*noise(3,1.2,stretch=(5,1)); l,_=light(h,1.5); t=noise(4,1.7)
save('soil',np.array([60,43,35])*(.50+.50*l[...,None])*(1+.10*t[...,None])+np.array([0,0,2]),62)
# dry dune sand where the bulbs are lifted: pale, combed by the harrow
yy=np.arange(H)[:,None]; w=noise(6,2.0)*3.0; ph=(yy+w)/30%1; ridge=np.minimum(ph/.62,(1-ph)/.38)*(.75+.25*noise(7,1.6)); crumb=np.maximum(noise(2,.7,lo=30,hi=200),0)**1.6
h=1.5*ridge+.42*noise(5,.7,lo=12)+.30*crumb; l,_=light(h,.40); t=noise(8,1.9)
save('sand',np.array([203,190,174])*(.62+.38*l[...,None])*(1+.022*t[...,None]),58)
# canal: slow ripples, the sky thinly on top; drawn at full size because it is smooth
H,W=1080,1920; fy=np.fft.fftfreq(H)[:,None]*H; fx=np.fft.fftfreq(W)[None,:]*W
swell=noise(9,3.0,lo=2,hi=24); wave=noise(10,1.0,lo=14,hi=60,stretch=(.55,2.6),angle=.22)+.7*noise(12,1.0,lo=24,hi=95,stretch=(.5,2.8),angle=-.12); h=swell+.11*wave; _,n=light(h,16.0); t=noise(11,2.4)
k=np.clip(.40-(n[...,0]*.35+n[...,1]*.75)*1.15,0,1)[...,None]**1.25; g=np.random.default_rng(1).normal(0,.8,(H,W,1))
save('canal',np.array([7,42,50])*(1-k)+np.array([24,80,88])*k+2*t[...,None]+g,70)
H,W=540,960; fy=np.fft.fftfreq(H)[:,None]*H; fx=np.fft.fftfreq(W)[None,:]*W
# the dike road: hard-burnt bricks laid across, each with its own fire
bw,bh=40,15; yy,xx=np.mgrid[0:H,0:W]; row=yy//bh; x=(xx+(row%2)*bw//2)%W; col=x//bw; r=np.random.default_rng(12); tone=r.normal(0,1,(H//bh+1,W//bw+1)); hue=r.random((H//bh+1,W//bw+1)); dx=np.minimum(x%bw,bw-1-x%bw); dy=np.minimum(yy%bh,bh-1-yy%bh)
edge=np.clip(np.minimum(dx,dy)/2.2,0,1); h=edge*2.2+.5*noise(13,1.1); l,_=light(h,.30); c=np.array([142,90,76])*(1-hue[row,col][...,None])+np.array([120,94,94])*hue[row,col][...,None]
c=c*(1+.10*tone[row,col][...,None]+.05*noise(14,1.0)[...,None])*(.55+.45*l[...,None]); c=c*(.62+.38*edge[...,None]); save('bricks',c*.92,62)
