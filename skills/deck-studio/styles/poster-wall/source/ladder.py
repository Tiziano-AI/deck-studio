"""ladder.webp: the bill-poster's ladder, bucket, brush and two rolled bills, cut out with their shadow, to stand on any wall slide.
Needs Blender: blender -b --factory-startup --python-exit-code 1 -P ladder.py -- /tmp/ladder.png 96
then: magick /tmp/ladder.png -channel A -level 7%,100% +channel -quality 80 ../images/ladder.webp      One unit is 100 px of the slide; x right, y up, z out of the wall."""
import bpy, sys, math, random
from mathutils import Vector
out, samples = sys.argv[sys.argv.index('--') + 1], int(sys.argv[sys.argv.index('--') + 2])
W, H = 7.4, 10.8
bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.refresh_devices()
for d in p.devices: d.use = d.type == 'METAL'
c = s.cycles; c.device = 'GPU'; c.samples = samples; c.use_denoising = True; c.denoising_use_gpu = True
s.render.resolution_x, s.render.resolution_y = int(W * 100), int(H * 100); s.render.film_transparent = True
s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = -0.55

def mat(name, ramp, stretch=(1, 1, 1), scale=2.0, rough=0.7, metal=0.0, splash=0.0):
    """two colours mixed by stretched noise, with an optional splash of dried paste"""
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; N = t.nodes.new; L = t.links.new
    co, mp, nz, rp = N('ShaderNodeTexCoord'), N('ShaderNodeMapping'), N('ShaderNodeTexNoise'), N('ShaderNodeValToRGB')
    mp.inputs['Scale'].default_value = stretch; nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 8; nz.inputs['Roughness'].default_value = 0.62
    L(co.outputs['Object'], mp.inputs[0]); L(mp.outputs[0], nz.inputs[0]); L(nz.outputs[0], rp.inputs[0])
    for e, (pos, col) in zip(rp.color_ramp.elements, ((0.36, ramp[0]), (0.64, ramp[1]))): e.position = pos; e.color = (*col, 1)
    col = rp.outputs[0]
    if splash:
        n2, r2, mx = N('ShaderNodeTexNoise'), N('ShaderNodeValToRGB'), N('ShaderNodeMix'); mx.data_type = 'RGBA'; n2.inputs['Scale'].default_value = 1.7; n2.inputs['Detail'].default_value = 6
        L(co.outputs['Object'], n2.inputs[0]); L(n2.outputs[0], r2.inputs[0]); r2.color_ramp.elements[0].position = 1 - splash; r2.color_ramp.elements[1].position = 1.02 - splash
        L(r2.outputs[0], mx.inputs[0]); L(col, mx.inputs[6]); mx.inputs[7].default_value = (0.82, 0.80, 0.74, 1); col = mx.outputs[2]
    L(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.25; bp.inputs['Distance'].default_value = 0.02; L(nz.outputs[0], bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal']); return m
wood = mat('wood', ((0.17, 0.075, 0.028), (0.50, 0.27, 0.11)), (9, 0.35, 9), 2.2, 0.72, splash=0.40)
rung = mat('rung', ((0.28, 0.14, 0.055), (0.60, 0.36, 0.16)), (9, 0.35, 9), 2.2, 0.55)
zinc = mat('zinc', ((0.34, 0.37, 0.39), (0.62, 0.65, 0.66)), (1, 1, 1), 5.0, 0.42, 0.75, splash=0.43)
paste = mat('paste', ((0.80, 0.77, 0.68), (0.88, 0.86, 0.79)), scale=3, rough=0.35)
paper = {k: mat(k, (v, [min(1, q * 1.08) for q in v]), scale=1.0, rough=0.8) for k, v in dict(yellow=(1.0, 0.60, 0.012), pink=(0.90, 0.24, 0.38), white=(0.90, 0.89, 0.85)).items()}

def put(verts, faces, m, smooth=True, bevel=0, thick=0):
    me = bpy.data.meshes.new('m'); me.from_pydata(verts, [], faces); me.update(); o = bpy.data.objects.new('o', me); bpy.context.collection.objects.link(o); me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if thick: q = o.modifiers.new('t', 'SOLIDIFY'); q.thickness = thick
    if bevel: q = o.modifiers.new('b', 'BEVEL'); q.width = bevel; q.segments = 3
    return o
def aim(o, a, b):
    """stand an object that was built along +y from a to b"""
    o.location = a; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 1, 0)).rotation_difference((Vector(b) - Vector(a)).normalized()); return o
def tube(a, b, r, m, n=40, thick=0):
    L = (Vector(b) - Vector(a)).length; v = [(r * math.cos(k / n * math.tau), y, r * math.sin(k / n * math.tau)) for y in (0, L) for k in range(n)]
    f = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    if not thick: f += [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    return aim(put(v, f, m, True, thick=thick), a, b)
def plank(a, b, w, d, m):
    L = (Vector(b) - Vector(a)).length; v = [(x, y, z) for y in (0, L) for x, z in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
    return aim(put(v, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], m, False, bevel=0.03), a, b)

lean = lambda y: 0.42 + (5.8 - y) * 0.105                                     # how far the ladder stands off the wall at height y
rail = lambda side, y: (-0.55 + side * (1.12 + (5.4 - y) * 0.018), y, lean(y))
for sd in (-1, 1): plank(rail(sd, -6.2), rail(sd, 6.2), 0.23, 0.36, wood)
for y in (4.35, 2.45, 0.55, -1.35, -3.25, -5.15): a, b = Vector(rail(-1, y)), Vector(rail(1, y)); tube(a - Vector((0.05, 0, 0)), b + Vector((0.05, 0, 0)), 0.095, rung)
# bucket on a hook, tipped a little so its rim shows
prof = [(0.0, 0.0), (0.60, 0.0), (0.62, 0.05), (0.86, 1.42), (0.92, 1.46), (0.90, 1.52), (0.83, 1.47), (0.60, 0.10)]; n = 72
v = [(r * math.cos(k / n * math.tau), y, r * math.sin(k / n * math.tau)) for r, y in prof for k in range(n)]
f = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)]
B = Vector((-0.42, -3.42, lean(-2.2) + 0.95)); tip = math.radians(17)
def inb(x, y, z): return B + Vector((x, y * math.cos(tip) - z * math.sin(tip), y * math.sin(tip) + z * math.cos(tip)))
def tilt(o): o.location = B; o.rotation_euler = (tip, 0, 0); return o
tilt(put(v, f, zinc)); tilt(put([(0.80 * math.cos(k / n * math.tau), 1.20, 0.80 * math.sin(k / n * math.tau)) for k in range(n)], [tuple(range(n - 1, -1, -1))], paste))
r = random.Random(4)
for a, L in ((1.15, 0.62), (1.45, 0.95), (1.62, 0.40), (2.05, 0.72), (0.75, 0.35)):                  # drips down the outside
    pt = lambda y: inb((0.62 + 0.24 * y / 1.42 + 0.004) * math.cos(a), y, (0.62 + 0.24 * y / 1.42 + 0.004) * math.sin(a))
    tube(pt(1.48), pt(1.48 - L), 0.036, paste, 16); bpy.ops.mesh.primitive_uv_sphere_add(radius=0.055, location=pt(1.48 - L), scale=(0.9, 1.25, 0.8), segments=20, ring_count=12); bpy.context.object.data.materials.append(paste); bpy.ops.object.shade_smooth()
arc = [inb(0.90 * math.cos(t), 1.44 + 0.98 * math.sin(t), 0.10 * math.sin(t)) for t in [math.pi * k / 24 for k in range(25)]]
for a, b in zip(arc, arc[1:]): tube(a, b, 0.026, zinc, 12)
top = inb(0, 2.42, 0.1); tube(top, (top.x, -1.27, lean(-1.35)), 0.026, zinc, 12)
# the long brush, standing in the paste, leaning on the rail
h0, h1 = inb(0.30, 0.75, 0.1), Vector((1.62, 3.55, lean(3.55) + 0.32)); tube(h0, h1, 0.082, rung)
# two bills, rolled, waiting behind the rungs; the third is on the wall
for m, a, b, rr in (('yellow', (-1.52, 0.72, 0.98), (0.92, 1.72, 0.72), 0.23), ('pink', (-1.18, 0.66, 1.36), (1.28, 1.28, 1.14), 0.20)):
    tube(a, b, rr, paper[m], 48, thick=0.012); tube(Vector(a) + (Vector(b) - Vector(a)) * 0.004, Vector(a) + (Vector(b) - Vector(a)) * 0.996, rr * 0.80, paper[m], 48, thick=0.012)
wall = put([(-12, -12, 0), (12, -12, 0), (12, 12, 0), (-12, 12, 0)], [(0, 1, 2, 3)], paper['white'], False); wall.is_shadow_catcher = True
l = bpy.data.lights.new('sun', 'SUN'); l.energy = 4.6; l.angle = 0.012; l.color = (1, 0.92, 0.80); o = bpy.data.objects.new('sun', l); bpy.context.collection.objects.link(o)
o.rotation_euler = Vector((-0.62, 0.56, 0.42)).to_track_quat('Z', 'Y').to_euler()          # the same sun as light.py
w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; g = w.node_tree.nodes['Background']; g.inputs[0].default_value = (0.72, 0.74, 0.80, 1); g.inputs[1].default_value = 0.55
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = H; o = bpy.data.objects.new('c', cam); bpy.context.collection.objects.link(o); o.location = (1.0, 0, 30); s.camera = o
s.render.filepath = out; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'; bpy.ops.render.render(write_still=True)
