"""Shared Blender helpers. Units: 1 = 100 px of the 1920 x 1080 stage, slide centre at the origin, z up, camera looks along +y."""
import bpy, sys, math, os, random
import numpy as np
from mathutils import Vector, noise
argv = sys.argv[sys.argv.index('--')+1:]
X = lambda px: (px-960)/100
Z = lambda py: (540-py)/100

def reset(w, h, samples, exposure=0.0, look='None', film=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'; p.refresh_devices()
    for d in p.devices: d.use = d.type == 'METAL'
    c = s.cycles; c.device = 'GPU'; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.02
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_use_gpu = True
    c.max_bounces = 24; c.transmission_bounces = 12; c.transparent_max_bounces = 24; c.sample_clamp_indirect = 6
    r = s.render; r.resolution_x = w; r.resolution_y = h; r.film_transparent = film
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = look; s.view_settings.exposure = exposure
    s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True
    return s

def link(o, mat=None):
    bpy.context.collection.objects.link(o)
    if mat: o.data.materials.append(mat)
    return o

def mesh(name, v, f, mat=None, smooth=True):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(p) for p in v], [], f); m.update()
    if smooth: m.polygons.foreach_set('use_smooth', [True]*len(m.polygons))
    return link(bpy.data.objects.new(name, m), mat)

def viewcam(dist, cx, cz, front=0.0, width=19.2):
    """View camera: the plane y=front stays to scale (width units across), seen from the point (cx, cz)."""
    c = bpy.data.cameras.new('c'); c.clip_end = 5000; c.sensor_width = 36; c.lens = 36*dist/width
    o = link(bpy.data.objects.new('c', c)); o.location = (cx, front-dist, cz); o.rotation_euler = (math.pi/2, 0, 0)
    c.shift_x = -cx/width; c.shift_y = -cz/width; bpy.context.scene.camera = o; return o

def sun(toward, energy, angle=0.01, color=(1, 1, 1)):
    """Sunlight arriving from the direction `toward`."""
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = energy; l.angle = angle; l.color = color
    o = link(bpy.data.objects.new('sun', l)); o.rotation_euler = Vector(toward).to_track_quat('Z', 'Y').to_euler(); return o

class Mat:
    """A tiny node helper."""
    def __init__(s, name):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.t.nodes.clear()
        s.out = s.t.nodes.new('ShaderNodeOutputMaterial')
    def n(s, typ, inp={}, **kw):
        n = s.t.nodes.new('ShaderNode'+typ)
        for k, v in kw.items(): setattr(n, k, v)
        for k, v in inp.items():
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, n.inputs[k])
            else: n.inputs[k].default_value = v
        return n
    def math(s, op, a, b=0.0): return s.n('Math', {0: a, 1: b}, operation=op).outputs[0]
    def done(s, sh): s.t.links.new(sh, s.out.inputs[0]); return s.m

def render(path):
    s = bpy.context.scene; s.render.filepath = path; s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA' if s.render.film_transparent else 'RGB'
    bpy.ops.render.render(write_still=True)
