"""A boxwood shuttle with a pirn of undyed wool, seen from above. blender -b --factory-startup -P shuttle.py -- <out.png> [samples]"""
import bpy, sys, math, numpy as np
from mathutils import Vector
out, spp = (sys.argv[sys.argv.index('--') + 1:] + ['128'])[:2]; rng = np.random.default_rng(4)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.refresh_devices()
for d in p.devices: d.use = d.type == 'METAL'
sc.cycles.device = 'GPU'; sc.cycles.samples = int(spp); sc.cycles.use_denoising = True

def mat(name, col, rough, metal=0, grain=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if grain:
        c = t.nodes.new('ShaderNodeTexCoord'); mp = t.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.35, 7, 7)
        n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 1.6; n.inputs['Detail'].default_value = 8; n.inputs['Distortion'].default_value = .5
        r = t.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .32; r.color_ramp.elements[1].position = .70
        r.color_ramp.elements[0].color = (*grain, 1); r.color_ramp.elements[1].color = (*col, 1)
        for a, z in ((c.outputs['Object'], mp.inputs[0]), (mp.outputs[0], n.inputs[0]), (n.outputs[0], r.inputs[0]), (r.outputs[0], b.inputs['Base Color'])): t.links.new(a, z)
    return m
def loft(name, xs, half, high, m, seg=48, sq=2.6):
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False); s = lambda v: np.sign(v) * np.abs(v) ** (2 / sq)
    v = [(x, h * s(np.cos(q)), z * s(np.sin(q))) for x, h, z in zip(xs, half, high) for q in a]
    f = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(len(xs) - 1) for j in range(seg)]
    f += [tuple(range(seg))[::-1], tuple(range((len(xs) - 1) * seg, len(xs) * seg))]
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, q)) for q in v], [], f); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(m); return o

wood = mat('box', (.62, .33, .12), .32, 0, (.36, .15, .045)); steel = mat('steel', (.62, .62, .66), .22, 1); wool = mat('wool', (.78, .70, .56), .95); dark = mat('in', (.20, .08, .03), .6)
x = np.linspace(-5.2, 5.2, 90); hull = loft('hull', x, .92 * (1 - np.abs(x / 6.1) ** 2.6) + .02, .62 * (1 - np.abs(x / 6.4) ** 3), wood)
c = np.linspace(-2.9, 2.9, 40); e = np.clip(1 - np.abs(c / 2.95) ** 9, 0, 1) ** .5; well = loft('well', c, .55 * e + .01, .9 * e + .01, dark, 48, 5); well.location.z = .62
b = hull.modifiers.new('b', 'BOOLEAN'); b.object = well; b.operation = 'DIFFERENCE'; b.solver = 'EXACT'; well.hide_render = True
for s in (-1, 1): q = np.linspace(0, 1, 24); loft('tip', s * (4.95 + 1.15 * q), .335 * np.sqrt(1 - q ** 1.7) + .004, .30 * np.sqrt(1 - q ** 1.7) + .004, steel, 40, 2)
q = np.linspace(-2.8, 2.7, 60); loft('pin', q, 0 * q + .07, 0 * q + .07, steel, 20, 2).location.z = .16
n = 9000; t = np.linspace(0, 1, n); fam = []                          # the pirn: wool wound back and forth on a cone
for k in range(26):
    u = -2.3 + 4.5 * (np.abs(((t * 9 + rng.random()) % 2) - 1)); r = .14 + .30 * np.clip((u + 2.5) / .7, 0, 1) * np.clip((2.35 - u) / 2.2, 0, 1) ** .55
    a = 2 * np.pi * (t * 190 + rng.random()); r = r + .018 * rng.random() + .012 * np.sin(t * 700 + k)
    fam.append(np.stack([u, r * np.cos(a), .16 + r * np.sin(a)], 1))
cu = bpy.data.hair_curves.new('w'); cu.add_curves([n] * len(fam)); cu.position_data.foreach_set('vector', np.concatenate(fam).astype('f').ravel())
cu.attributes.new('radius', 'FLOAT', 'POINT').data.foreach_set('value', np.full(n * len(fam), .018, 'f')); o = bpy.data.objects.new('w', cu); sc.collection.objects.link(o); cu.materials.append(wool); sc.cycles_curves.shape = 'THICK'

def light(kind, loc, e, size):
    l = bpy.data.lights.new('l', kind); l.energy = e; l.angle = size
    o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.rotation_euler = Vector(loc).to_track_quat('Z', 'Y').to_euler()
light('SUN', (-.5, .75, .7), 3.4, .15); light('SUN', (.2, .5, 1.6), .8, 1.0)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bgn = next((k for k in w.node_tree.nodes if k.type == 'BACKGROUND'), None)
if bgn: bgn.inputs[0].default_value = (.9, .88, 1, 1); bgn.inputs[1].default_value = .55
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 12.6; oc = bpy.data.objects.new('c', cam); sc.collection.objects.link(oc); oc.location = (0, 0, 20); sc.camera = oc
sc.render.resolution_x, sc.render.resolution_y = 1100, 190; sc.render.film_transparent = True; sc.view_settings.view_transform = 'AgX'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = out; bpy.ops.render.render(write_still=True)
