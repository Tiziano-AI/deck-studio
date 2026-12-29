"""The weak layer against the light: depth hoar, hollow six-sided cups a few millimetres across, standing loosely on one another.
out.png samples   (a strip 1920 x 120 px, white where nothing stops the light)"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
out, S = argv[0], int(argv[1]); W, H = 1920, 120
s = reset(W, H, S, exposure=.25, look='AgX - High Contrast'); random.seed(8)

def cup(r, h, t):
    v, f = [], []
    rings = [(r*.35, 0), (r*.6, h*.33), (r*.63, h*.36), (r*.82, h*.66), (r*.85, h*.69), (r, h)]      # stepped like the real thing
    prof = rings + [(a-t, b+(t*.6 if i == 0 else 0)) for i, (a, b) in reversed(list(enumerate(rings)))]
    for a, b in prof: v += [(a*math.cos(q*math.pi/3), a*math.sin(q*math.pi/3), b) for q in range(6)]
    for m in range(len(prof)-1):
        for q in range(6): f.append((m*6+q, m*6+(q+1)%6, (m+1)*6+(q+1)%6, (m+1)*6+q))
    f.append(tuple(range(5, -1, -1))); f.append(tuple(range(len(v)-6, len(v)))); return v, f
k = Mat('ice'); ice = k.done(k.n('BsdfPrincipled', {'Base Color': (.86, .95, 1, 1), 'Roughness': .06, 'IOR': 1.31, 'Transmission Weight': 1.0}).outputs[0])
kinds = []
for r, h, t in ((.15, .20, .022), (.12, .24, .02), (.18, .15, .024)):
    v, f = cup(r, h, t); m = bpy.data.meshes.new('cup'); m.from_pydata(v, [], f); m.materials.append(ice); kinds.append(m)
for _ in range(620):
    o = link(bpy.data.objects.new('g', random.choice(kinds))); q = random.uniform(.55, 1.35); o.scale = (q,)*3
    o.location = (random.uniform(-9.9, 9.9), random.uniform(0, .8), random.uniform(-.55, .42)); o.rotation_euler = [random.uniform(-1.3, 1.3), random.uniform(-1.3, 1.3), random.random()*6.3]
k = Mat('light'); m = k.done(k.n('Emission', {'Color': (1, .985, .95, 1), 'Strength': 3.2}).outputs[0])
mesh('sunlit pit', [(-14, 3, -4), (14, 3, -4), (14, 3, 4), (-14, 3, 4)], [(0, 1, 2, 3)], m, False)
b = s.world.node_tree.nodes['Background']; b.inputs[0].default_value = (.05, .23, .72, 1); b.inputs[1].default_value = .9
viewcam(30, 0, .0)
render(out)
