"""The snooker table, the balls and the lamp, in Blender (5.2, Cycles). 1 unit = 100 mm.
Table positions are the ones in shots.json: x from the left cushion, y down from the top cushion, in mm."""
import bpy, math, json, os, sys
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); W = 17.78
argv = sys.argv[sys.argv.index("--") + 1:]
SHOTS = json.load(open(os.path.join(HERE, "shots.json")))
P = lambda x, y, z=0.0: (x / 100, -y / 100, z)

def scene(w, h, samples, alpha=False):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.refresh_devices()
    for d in p.devices: d.use = d.type == "METAL"
    c = s.cycles; c.device = "GPU"; c.samples = samples; c.use_denoising = True; c.denoising_use_gpu = True
    c.sample_clamp_indirect = 6; c.max_bounces = 8
    s.render.resolution_x, s.render.resolution_y = w, h; s.render.film_transparent = alpha
    s.view_settings.view_transform = "Khronos PBR Neutral"
    s.world = bpy.data.worlds.new("room"); s.world.use_nodes = True
    n = s.world.node_tree.nodes; b = n.get("Background") or n.new("ShaderNodeBackground"); o = n.get("World Output") or n.new("ShaderNodeOutputWorld")
    s.world.node_tree.links.new(b.outputs[0], o.inputs[0]); b.inputs[0].default_value = (0.50, 0.50, 0.48, 1); b.inputs[1].default_value = 0.03
    return s

class Mat:
    def __init__(s, name):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.t.nodes.clear(); s.out = s.t.nodes.new("ShaderNodeOutputMaterial")
    def node(s, kind, inputs={}, **props):
        n = s.t.nodes.new("ShaderNode" + kind)
        for k, v in props.items(): setattr(n, k, v)
        for k, v in inputs.items(): s.put(v, n.inputs[k])
        return n
    def put(s, v, socket):
        if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, socket)
        else: socket.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and socket.type == "RGBA" else v
    def noise(s, vec, scale, detail=4, rough=0.6, stretch=None):
        if stretch: vec = s.node("Mapping", {"Vector": vec, "Scale": stretch}).outputs[0]
        return s.node("TexNoise", {"Vector": vec, "Scale": scale, "Detail": detail, "Roughness": rough}).outputs[0]
    def math(s, op, a, b): return s.node("Math", {0: a, 1: b}, operation=op).outputs[0]
    def ramp(s, f, stops):
        n = s.node("ValToRGB", {0: f}); e = n.color_ramp.elements
        while len(e) < len(stops): e.new(0.5)
        for el, (at, c) in zip(e, stops): el.position = at; el.color = (*c, 1)
        return n.outputs[0]
    def surface(s, **k):
        p = s.node("BsdfPrincipled", {a.replace("_", " "): v for a, v in k.items()}); s.t.links.new(p.outputs[0], s.out.inputs[0]); return s.m

def cloth(close=False):
    m = Mat("cloth"); at = m.node("NewGeometry").outputs["Position"]
    nap = m.noise(at, 7, 6, 0.75, (1.3, 0.5, 1)); fuzz = m.noise(at, 60 if not close else 90, 5, 0.75); worn = m.noise(at, 0.22, 3)
    c = m.ramp(m.math("ADD", m.math("MULTIPLY", nap, 0.55), m.math("MULTIPLY", worn, 0.45)), [(0.25, (0.0050, 0.112, 0.042)), (0.75, (0.0080, 0.150, 0.060))])
    if close: c = m.node("Mix", {0: 0.30, 6: c, 7: m.ramp(fuzz, [(0.36, (0.001, 0.05, 0.022)), (0.66, (0.016, 0.26, 0.125))])}, data_type="RGBA").outputs[2]
    b = m.node("Bump", {"Height": m.math("ADD", m.math("MULTIPLY", nap, 0.25), fuzz), "Strength": 0.55 if close else 0.25, "Distance": 0.012}).outputs[0]
    return m.surface(Base_Color=c, Roughness=0.96, Normal=b, Sheen_Weight=0.10 if close else 0.2, Sheen_Roughness=0.45, Sheen_Tint=(0.55, 0.95, 0.7), Specular_IOR_Level=0.08)

def wood():
    m = Mat("wood"); at = m.node("TexCoord").outputs["Object"]; g = m.noise(at, 2.6, 9, 0.62, (0.22, 3, 3))
    return m.surface(Base_Color=m.ramp(g, [(0.3, (0.018, 0.005, 0.003)), (0.55, (0.062, 0.016, 0.007)), (0.75, (0.12, 0.036, 0.014))]), Roughness=0.35, Coat_Weight=0.8, Coat_Roughness=0.08)

def plain(name, colour, rough=0.5, **k): return Mat(name).surface(Base_Color=colour, Roughness=rough, **k)

BALLS = {"white": (0.84, 0.80, 0.70), "red": (0.42, 0.003, 0.005), "yellow": (0.86, 0.50, 0.012), "green": (0.004, 0.10, 0.045),
         "brown": (0.150, 0.047, 0.013), "blue": (0.006, 0.06, 0.36), "pink": (0.80, 0.22, 0.24), "black": (0.0035, 0.0035, 0.004)}
def ball(colour, x, y, r=26.25):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=192, ring_count=96, radius=r / 100, location=P(x, y, r / 100)); bpy.ops.object.shade_smooth()
    o = bpy.context.object; sss = {"Subsurface_Weight": 0.25, "Subsurface_Radius": (0.05, 0.04, 0.025), "Subsurface_Scale": 1.0} if colour == "white" else {}
    o.data.materials.append(plain(colour, BALLS[colour], 0.035, IOR=1.56, **sss)); return o

def mesh(name, verts, faces, mat):
    m = bpy.data.meshes.new(name); m.from_pydata(verts, [], faces); m.update(); o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o); o.data.materials.append(mat); return o

def lamp(x, y, z, w, h, power, seen=False, colour=(1, 0.94, 0.84)):
    l = bpy.data.lights.new("lamp", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = w, h; l.energy = power; l.color = colour
    o = bpy.data.objects.new("lamp", l); bpy.context.collection.objects.link(o); o.location = P(x, y, z); o.visible_camera = seen; return o

def key(power):
    """The lamp as the ball sprites see it: from the upper left, so cushions and balls throw shadows the same way."""
    l = bpy.data.lights.new("key", "SUN"); l.energy = power; l.angle = 0.30; l.color = (1, 0.95, 0.86)
    o = bpy.data.objects.new("key", l); bpy.context.collection.objects.link(o); o.rotation_euler = Vector((-4.3, 4.0, 8.5)).to_track_quat("Z", "Y").to_euler()

def table(cl, long=1400):
    """Bed, three cushions and two corner pockets at the top end; `long` is how much of the length to build."""
    A, C = 95, 70                                          # where a cushion starts to curve, and its radius
    hole = 48; H = [(-25, -25), (W * 100 + 25, -25)]
    bed = mesh("bed", [P(-150, -150), P(W * 100 + 150, -150), P(W * 100 + 150, long + 600), P(-150, long + 600)], [(3, 2, 1, 0)], cl)
    side = [(1.5, 0.0), (0.16, 0.0), (0.05, 0.30), (0.0, 0.345), (0.006, 0.375), (0.03, 0.40), (0.10, 0.415), (0.52, 0.44), (0.56, 0.40)]
    side = side[1:]
    def cushion(path, out):
        v, f = [], []; k = len(side)
        for (x, y), (ox, oy) in zip(path, out): v += [P(x + ox * o * 100, y + oy * o * 100, z) for o, z in side]
        for i in range(len(path) - 1): f += [(i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j) for j in range(k - 1)]
        o = mesh("cushion", v, f, cl); o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons)); o.data.update()
        mod = o.modifiers.new("n", "WEIGHTED_NORMAL"); return o
    arc = lambda cx, cy, a, b: [((cx + C * math.cos(math.radians(t)), cy + C * math.sin(math.radians(t))), (-math.cos(math.radians(t)), -math.sin(math.radians(t)))) for t in [a + (b - a) * i / 24 for i in range(25)]]
    top = arc(A, -C, 195, 90) + arc(W * 100 - A, -C, 90, -15); cushion([p for p, _ in top], [o for _, o in top])
    left = arc(-C, A, -105, 0) + [((0, long + 600), (-1, 0))]; cushion([p for p, _ in left], [o for _, o in left])
    right = arc(W * 100 + C, A, 285, 180) + [((W * 100, long + 600), (1, 0))]; cushion([p for p, _ in right], [o for _, o in right])
    wd, leather, brass, dark = wood(), plain("leather", (0.022, 0.010, 0.006), 0.5), plain("brass", (0.72, 0.43, 0.13), 0.24, Metallic=1.0), plain("hole", (0.001, 0.001, 0.001), 1.0, Specular_IOR_Level=0.0)
    cutters = []
    for hx, hy in H:
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.60, depth=4, location=P(hx, hy)); cutters.append(bpy.context.object); cutters[-1].hide_render = True; cutters[-1].display_type = "WIRE"
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=hole / 100, depth=0.01, location=P(hx, hy, 0.006)); bpy.context.object.data.materials.append(dark)
        for major, minor, z, mt in ((0.535, 0.075, 0.40, leather), (0.62, 0.035, 0.455, brass)):
            bpy.ops.mesh.primitive_torus_add(major_segments=128, minor_segments=24, major_radius=major, minor_radius=minor, location=P(hx, hy, z)); o = bpy.context.object; o.data.materials.append(mt); bpy.ops.object.shade_smooth()
            # the ring is open towards the table, where the ball comes in
            sx, sy = (1 if hx < 0 else -1), -1
            box = mesh("cut", [P(hx + sx * a, hy - sy * b, c) for c in (-1, 2) for a, b in ((-6, 46), (46, -6), (140, 88), (88, 140))], [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], dark); box.hide_render = True
            bpy.context.view_layer.objects.active = box; bpy.ops.object.select_all(action="DESELECT"); box.select_set(True); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.normals_make_consistent(); bpy.ops.object.mode_set(mode="OBJECT")
            b = o.modifiers.new("open", "BOOLEAN"); b.object = box; b.operation = "DIFFERENCE"; b.solver = "EXACT"
    for x0, y0, x1, y1 in ((-400, -400, W * 100 + 400, -52), (-400, -60, -52, long + 600), (W * 100 + 52, -60, W * 100 + 400, long + 600)):
        w, h = x1 - x0, y1 - y0; bpy.ops.mesh.primitive_cube_add(size=1, location=P((x0 + x1) / 2, (y0 + y1) / 2, 0.20)); o = bpy.context.object
        if h > w: o.rotation_euler[2] = math.pi / 2; w, h = h, w
        o.scale = (w / 100, h / 100, 0.50); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.data.materials.append(wd)
        for c in cutters: b = o.modifiers.new("c", "BOOLEAN"); b.object = c; b.operation = "DIFFERENCE"; b.solver = "EXACT"
        b = o.modifiers.new("b", "BEVEL"); b.width = 0.035; b.segments = 4; b.limit_method = "ANGLE"
    return bed

def look(eye, at, lens, focus=None, fstop=2.8, shift=(0, 0)):
    c = bpy.data.cameras.new("c"); c.lens = lens; c.clip_start = 0.01; c.clip_end = 500; c.shift_x, c.shift_y = shift
    o = bpy.data.objects.new("c", c); bpy.context.collection.objects.link(o); o.location = eye; bpy.context.scene.camera = o
    o.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    if focus: c.dof.use_dof = True; c.dof.focus_distance = (Vector(focus) - Vector(eye)).dot(o.matrix_basis.to_quaternion() @ Vector((0, 0, -1))); c.dof.aperture_fstop = fstop
    return o
def above(x, y, wide):
    c = bpy.data.cameras.new("c"); c.type = "ORTHO"; c.ortho_scale = wide / 100; o = bpy.data.objects.new("c", c)
    bpy.context.collection.objects.link(o); o.location = P(x, y, 40); bpy.context.scene.camera = o
def render(path):
    s = bpy.context.scene; s.render.filepath = path; s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA" if s.render.film_transparent else "RGB"; bpy.ops.render.render(write_still=True)
