"""Evening: an avalanche shovel left standing in untouched snow, the sun low behind it.   out.png samples scale"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
out, S, sc = argv[0], int(argv[1]), float(argv[2])
s = reset(int(1920*sc), int(1080*sc), S, exposure=-.05, look='AgX - Medium High Contrast')
def height(x, y):
    p = Vector((x*.22+3, y*.42, 0)); q = Vector((x*.9+.5*y, y*3.1, 4))
    return .17*noise.fractal(p, 1, 2, 3) + .024*noise.fractal(q, 1, 2.1, 5)*(.4+.6*min(1, abs(noise.noise(p*1.7))*3))
# finer towards the eye, coarser towards the horizon
ys = np.concatenate([np.linspace(-7.5, 2, 620), 2+np.linspace(0, 1, 260)[1:]**2*60]); nx = 760; v = []
for y in ys:
    w = 5.2 + (y+8.5)*.62
    for i in range(nx+1): x = (i/nx-.5)*2*w; v.append((x, y, height(x, y)))
f = [(j*(nx+1)+i, j*(nx+1)+i+1, (j+1)*(nx+1)+i+1, (j+1)*(nx+1)+i) for j in range(len(ys)-1) for i in range(nx)]
k = Mat('snow'); pos = k.n('NewGeometry').outputs['Position']
g1 = k.n('TexNoise', {'Vector': pos, 'Scale': 70, 'Detail': 5, 'Roughness': .8}).outputs[0]
sp = k.n('TexVoronoi', {'Vector': pos, 'Scale': 260}); gl = k.math('GREATER_THAN', k.n('SeparateColor', {'Color': sp.outputs[1]}).outputs[0], .985)      # one crystal in seventy is turned to the sun
b = k.n('Bump', {'Height': g1, 'Strength': .55, 'Distance': .012})
p = k.n('BsdfPrincipled', {'Base Color': (.93, .955, .985, 1), 'Roughness': .6, 'Normal': b.outputs[0], 'Subsurface Weight': 1, 'Subsurface Radius': (.5, .8, 1), 'Subsurface Scale': .05, 'Emission Color': (1, .86, .72, 1), 'Emission Strength': k.math('MULTIPLY', gl, .55)})
mesh('field', v, f, k.done(p.outputs[0]))

def mat(name, col, rough, metal=0): k = Mat(name); return k.done(k.n('BsdfPrincipled', {'Base Color': (*col, 1), 'Roughness': rough, 'Metallic': metal}).outputs[0])
paint, alu, black = mat('paint', (.86, .085, .012), .35), mat('shaft', (.62, .66, .72), .28, 1), mat('grip', (.012, .014, .02), .5)
root = bpy.data.objects.new('shovel', None); link(root)
def add(o): o.parent = root; return o
def tube(pts, r, m, flat=1.0, n=20):
    v, f = [], []; P = [Vector(p) for p in pts]
    for i, c in enumerate(P):
        t = (P[min(i+1, len(P)-1)]-P[max(i-1, 0)]).normalized(); a = t.cross(Vector((0, 1, 0))).normalized(); q = t.cross(a)
        v += [c + a*math.cos(6.283*j/n)*r + q*math.sin(6.283*j/n)*r*flat for j in range(n)]
    f = [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j) for i in range(len(P)-1) for j in range(n)] + [tuple(range(n))[::-1], tuple(range(len(v)-n, len(v)))]
    return add(mesh('tube', v, f, m))
# blade: a scoop with raised ribs, most of it in the snow
nu, nv = 60, 70; v = []
for j in range(nv+1):
    t = j/nv; z = .62-t*1.02
    for i in range(nu+1):
        u = i/nu*2-1; w = .40*(1-.55*max(0, .10-t)/.10*.8)*(1-.10*t); e = abs(u)
        y = .13*e**3 + .05*(1-t)**6 - .02*math.exp(-((e-.42)/.09)**2)*(t > .12)*(1-t)*1.2
        v.append((u*w, y, z))
fb = [(j*(nu+1)+i, j*(nu+1)+i+1, (j+1)*(nu+1)+i+1, (j+1)*(nu+1)+i) for j in range(nv) for i in range(nu)]
o = add(mesh('blade', v, fb, paint)); m = o.modifiers.new('t', 'SOLIDIFY'); m.thickness = .018
tube([(0, .0, .36), (0, -.01, .50), (0, .0, .72)], .062, paint, .8); tube([(0, 0, .62), (0, 0, 1.2), (0, 0, 1.98)], .045, alu, .72)
tube([(0, 0, 1.34), (0, 0, 1.40)], .058, black, .8)
ring = [(.17*math.sin(a)*(1.0+.25*max(0, math.cos(a))), 0, 2.13-.17*math.cos(a)*(.95)) for a in np.linspace(.0, 6.283, 41)]
tube(ring[1:-1]+[ring[-1]], .036, black); tube([(0, 0, 1.90), (0, 0, 2.0)], .055, black, .85); tube([(-.19, 0, 2.27), (0, 0, 2.29), (.19, 0, 2.27)], .045, black)
root.location = (1.72, -.2, height(1.72, -.2)-.02); root.rotation_euler = (math.radians(-7), math.radians(6), math.radians(24))
# snow pushed up where the blade went in
random.seed(5)
for _ in range(170):
    a = random.random()*6.28; d = abs(random.gauss(.0, .16)); x = 1.72+math.cos(a)*(.40+d)*.95; y = -.2+math.sin(a)*(.10+d)*1.1; r = random.uniform(.008, .045)*(1-min(.8, d*1.6))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, height(x, y)+r*.45)); q = bpy.context.object; q.rotation_euler = (random.random()*6, random.random()*6, 0)
    for w in q.data.vertices: w.co *= random.uniform(.7, 1.25)
    q.scale = (1, random.uniform(.6, 1), random.uniform(.6, .95)); q.data.materials.append(bpy.data.materials['snow'])

nt = s.world.node_tree; g = nt.nodes; g.clear(); L = nt.links.new
tc = g.new('ShaderNodeTexCoord'); sep = g.new('ShaderNodeSeparateXYZ'); rp = g.new('ShaderNodeValToRGB'); a = g.new('ShaderNodeBackground'); d = g.new('ShaderNodeBackground'); mx = g.new('ShaderNodeMixShader'); lp = g.new('ShaderNodeLightPath'); o = g.new('ShaderNodeOutputWorld')
L(tc.outputs['Window'], sep.inputs[0]); L(sep.outputs['Y'], rp.inputs[0]); L(rp.outputs[0], a.inputs[0]); L(lp.outputs['Is Camera Ray'], mx.inputs[0]); L(d.outputs[0], mx.inputs[1]); L(a.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])
e = rp.color_ramp.elements; e[0].position = .77; e[0].color = (1.0, .66, .42, 1); e[1].position = 1; e[1].color = (.20, .33, .80, 1); n = rp.color_ramp.elements.new(.86); n.color = (.95, .56, .56, 1)
a.inputs[1].default_value = 1.7; d.inputs[0].default_value = (.22, .36, .92, 1); d.inputs[1].default_value = .62
sun((-.17, 1, .25), 9.5, .012, (1, .57, .33))
c = bpy.data.cameras.new('c'); c.lens = 42; c.sensor_width = 36; cam = link(bpy.data.objects.new('c', c)); cam.location = (0, -8.2, 2.25); cam.rotation_euler = (Vector((0, 0, .62))-cam.location).to_track_quat('-Z', 'Y').to_euler(); s.camera = cam
render(out)
