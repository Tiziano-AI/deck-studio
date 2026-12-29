"""A 'broken' petal seen from very close: slivers of colour run along the veins and feather out. Writes one SVG.
   python3 flames.py OUT.svg [seed] [dark] [mid] [light]      nothing to install"""
import sys,math,random
out=sys.argv[1]; R=random.Random(int(sys.argv[2]) if len(sys.argv)>2 else 5); tones=(sys.argv[3:6]+['#7d0a2c','#b3143c','#e2788b'][len(sys.argv[3:6]):])
def at(s,v):
    """a point on the petal: v runs from the base (off the right edge) to the tip, s from one side to the other"""
    x=2120-2500*v; w=900*math.sin(math.pi*min(1,.17+.75*v))**.75; mid=560-190*math.sin(v*2.2)+150*(v-.1)**2; return x,mid+s*w+26*math.sin(v*5+s*3)*(1-abs(s))
def sliver(s,v0,v1,w,lean=0.0,n=5):
    """a tapered streak that follows the vein s from v0 to v1"""
    a=[];b=[]
    for i in range(n+1):
        t=i/n; x,y=at(s+lean*t*t,v0+(v1-v0)*t); k=w*(1-t)**.75*min(1,.35+t*4); a.append((x,y-k)); b.append((x,y+k))
    m=lambda p,q:((p[0]+q[0])/2,(p[1]+q[1])/2); K=3; a=[(p*K,q*K) for p,q in a]; b=[(p*K,q*K) for p,q in b]; x,y=round(a[0][0]),round(a[0][1]); d=f'M{x} {y}'
    for side in(a,b[::-1]):
        for i in range(1,len(side)):
            c=side[i]; e=m(c,side[i+1]) if i<len(side)-1 else c; q=[round(c[0])-x,round(c[1])-y,round(e[0])-x,round(e[1])-y]; d+=('q'+' '.join(map(str,q))).replace(' -','-'); x+=q[2]; y+=q[3]
    return d+'z'
def reach(s):
    """how far the colour runs: a long flame on the midrib, tongues beside it, feathers at the rims"""
    q=abs(s); return .16+.33*math.exp(-(s/.09)**2)+.15*math.exp(-((q-.36)/.07)**2)+.40*max(0,(q-.62)/.38)**1.1+.05*math.sin(s*23)
paths={t:[] for t in tones}
for k in range(200): s=R.uniform(-1,1); L=reach(s)*R.uniform(.92,1.30); paths[tones[2]].append(sliver(s,-.02,max(.05,L),R.uniform(1.5,4.5),R.gauss(0,.012)))
for k in range(270): s=R.uniform(-1,1); L=reach(s)*R.uniform(.62,1.04); paths[tones[1]].append(sliver(s,-.02,max(.05,L),R.uniform(3.5,11),R.gauss(0,.010)))
for k in range(200): s=R.uniform(-1,1); L=reach(s)*R.uniform(.30,.80); paths[tones[0]].append(sliver(s,-.02,max(.04,L),R.uniform(4,14),R.gauss(0,.008)))
veins=''.join(sliver(s/34+R.uniform(-.01,.01),R.uniform(.0,.2),R.uniform(.8,1.04),1.5,0,9) for s in range(-34,35))
open(out,'w').write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5760 3240"><path fill="#d9ccd2" opacity=".5" d="'+veins+'"/>'+''.join(f'<path fill="{t}" d="{"".join(paths[t])}"/>' for t in (tones[2],tones[1],tones[0]))+'</svg>')
