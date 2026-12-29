"""Small strips of loose things seen from above, for bed.js to plant. Usage: bl.sh sprites.py OUTDIR [name ...]"""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from plants import *
out=argv[0]; want=argv[1:]
def strip(name,make,n,cell,span,samples=96,**kw):
    """n things in a row, each in a square cell of `cell` px that shows `span` units"""
    if want and name not in want: return
    stage(n*cell,cell,samples,**kw); make_all=make(); G=span*1.0
    for i in range(n):
        o=make_all(i); o.location=((i-(n-1)/2)*G,0,0)
    ortho(n*span,(0,0,60)); render(f'{out}/{name}.png'); print('ok',name)
def flowers(c):
    def go():
        m=petal_mat(c,COL[c]); st=plain('st',(0.02,0.012,0.02) if c in('red','night','pink','white') else (0.30,0.16,0.02),.7); pi=plain('pi',(0.45,0.46,0.12),.5); R=random.Random(c)
        def one(i):
            op=[.26,.33,.38,.42,.45,.48,.50,.53,.57,.62,.70,.80][i]; k=1.17-.030*i; o=flower(f'f{i}',m,st,pi,i*7+3,op); o.scale=(k,k,k); o.rotation_euler=(R.uniform(-.2,.2),R.uniform(-.2,.2),R.uniform(0,6.28)); return o
        return one
    return go
for c in COL: strip(c,flowers(c),12,96,2.8)
def leaves(cut):
    def go():
        m=leaf_mat('l',(0.085,0.205,0.075),.28); ct=(leaf_mat('s',(0.16,0.30,0.10)),plain('c',(0.62,0.74,0.36),.4)) if cut else None
        return lambda i: rosette(f'r{i}',m,i+20*bool(cut),4,2.5,.42,ct)
    return go
strip('leaves',leaves(False),12,144,5.6); strip('cut',leaves(True),12,144,5.6)
def bulbs():
    m=skin_mat(); R=random.Random(4)
    def one(i):
        o=bulb(f'b{i}',m,i); q=R.uniform(0,6.28); tilt=R.uniform(1.15,1.62) if i%4 else R.uniform(.2,.5)
        o.rotation_euler=(0,tilt,q); d=Vector((math.sin(tilt)*math.cos(q),math.sin(tilt)*math.sin(q),0))*1.1
        for v in o.data.vertices: v.co.z-=1.1
        return o
    return one
strip('bulbs',bulbs,12,144,2.75)
def tufts():
    m=leaf_mat('g',(0.15,0.27,0.035),.35); return lambda i: tuft(f't{i}',m,i)
strip('grass',tufts,8,112,4.4)
def petals():
    m=petal_mat('white',(0.88,0.86,0.80),((.86,.82,.70),(.87,.84,.76))); R=random.Random(6)
    def one(i): o=petal(f'p{i}',m,i); o.rotation_euler=(R.uniform(-.35,.35),R.uniform(-.35,.35),R.uniform(0,6.28)); return o
    return one
strip('petals',petals,12,64,2.2)          # white; bed.js tints them
