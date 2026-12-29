"""Wool, fibre by fibre, in Blender. Neutral grey: colour is added in the page.
   blender -b --factory-startup -P yarn.py -- <twill|strand|wind|tassel> <out-prefix> [samples]
Writes <out>-shade.png (16-bit light) and <out>-mask.png (what is yarn; for twill: what is warp)."""
import bpy, sys, math, numpy as np
from mathutils import Vector
job, out, spp = (sys.argv[sys.argv.index('--') + 1:] + ['96'])[:3]
rng = np.random.default_rng(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences
p.compute_device_type = 'METAL'; p.refresh_devices()
for d in p.devices: d.use = d.type == 'METAL'
sc.cycles.device = 'GPU'; sc.cycles.use_denoising = False
sc.cycles_curves.shape = 'THICK'

def flat(v, light=True):
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    o = t.nodes.new('ShaderNodeOutputMaterial'); n = t.nodes.new('ShaderNodeBsdfDiffuse' if light else 'ShaderNodeEmission')
    n.inputs[0].default_value = (v, v, v, 1); t.links.new(n.outputs[0], o.inputs[0]); return m

def smooth(n, L, k, amp):
    """slow noise along a yarn that joins up with itself after L"""
    s = np.linspace(0, 1, n)[None]; f = np.arange(1, k + 1)
    a = rng.normal(0, 1, (k,)) / np.sqrt(f); q = rng.random(k) * 6.28
    return amp * (a[:, None] * np.sin(2 * np.pi * f[:, None] * s + q[:, None])).sum(0)

def yarn(path, side, up, R, plies, turns, fibres, r, hairs=0.05, fuzz=1.0, taper=None, flatten=1.0, sink=(0.40, 0.66, 0.75)):
    """path (n,3), side/up (n,3) frame; returns (fibres*plies, n, 3) points"""
    n = len(path); s = np.linspace(0, 1, n); P = []
    rp = R * sink[0]; rf = R * sink[1]                 # plies sunk into each other
    rad = np.ones(n) if taper is None else taper
    for k in range(plies):
        a = 2 * np.pi * (turns * s + k / plies) + smooth(n, 1, 4, 0.12)
        for _ in range(fibres):
            q = math.sqrt(rng.random()); w = rng.random() * 6.283
            stray = rng.random() < hairs
            q = q * (1 + smooth(n, 1, 9, 0.10));
            if stray: q = q + fuzz * np.clip(smooth(n, 1, 24, 0.55) - 0.35, 0, 1.6)
            b = w - 2 * np.pi * turns * sink[2] * s + smooth(n, 1, 6, 0.25)
            u = (rp * np.cos(a) + rf * q * np.cos(b)) * rad; v = (rp * np.sin(a) + rf * q * np.sin(b)) * rad * flatten
            P.append(path + side * u[:, None] + up * v[:, None])
    return np.stack(P)

def wisps(path, side, up, R, count, length, lift, m=14):
    """loose fibre ends standing off a yarn"""
    n = len(path); i = rng.integers(0, n, count); a = rng.random(count) * 6.283; q = np.linspace(0, 1, m)
    d = path[np.minimum(i + 1, n - 1)] - path[np.maximum(i - 1, 0)]; d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9; d *= rng.choice([-1, 1], (count, 1))
    o = side[i] * np.cos(a)[:, None] + up[i] * np.sin(a)[:, None]; c = np.cross(d, o); k = rng.normal(0, 1, (count, 1, 1)); h = lift * rng.gamma(1.6, .5, (count, 1, 1))
    l = length * rng.uniform(.5, 1.4, (count, 1, 1)); q = q[None, :, None]
    return path[i][:, None] + o[:, None] * (R * .93 + h * (q ** 1.6 - .55 * q ** 4)) + d[:, None] * l * q + c[:, None] * k * l * .28 * q ** 2

def add(strands, mat, radius):
    c = bpy.data.hair_curves.new('w'); n = strands.shape[1]
    c.add_curves([n] * len(strands)); c.position_data.foreach_set('vector', strands.astype('f').ravel())
    a = c.attributes.get('radius') or c.attributes.new('radius', 'FLOAT', 'POINT')
    a.data.foreach_set('value', np.full(len(strands) * n, radius, 'f'))
    o = bpy.data.objects.new('w', c); sc.collection.objects.link(o); o.data.materials.append(mat); return o

def light(vec, e, angle):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.angle = angle
    o = bpy.data.objects.new('s', l); sc.collection.objects.link(o); o.rotation_euler = Vector(vec).to_track_quat('Z', 'Y').to_euler()

def shoot(w, h, px, cx, cy):
    """orthographic from above, px pixels to the thread"""
    sc.render.resolution_x, sc.render.resolution_y = w, h
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = max(w, h) / px; c.clip_end = 200
    o = bpy.data.objects.new('c', c); sc.collection.objects.link(o); o.location = (cx, cy, 50); sc.camera = o
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; b = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground')
    sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'BW'; sc.render.image_settings.color_depth = '16'
    b.inputs[0].default_value = (1, 1, 1, 1); b.inputs[1].default_value = FILL; sc.cycles.samples = int(spp); sc.render.filepath = out + '-shade.png'
    if job != 'twill':  # keep the sky's light but not its picture
        bpy.context.view_layer.cycles.use_pass_volume_direct = False; sc.render.film_transparent = True
        sc.render.image_settings.color_mode = 'BW'
    bpy.ops.render.render(write_still=True)
    for ob, v in PARTS: ob.data.materials.clear(); ob.data.materials.append(flat(v, False))
    b.inputs[1].default_value = 0; sc.cycles.samples = 48; sc.render.filepath = out + '-mask.png'; bpy.ops.render.render(write_still=True)

X, Y, Z = np.eye(3); PARTS = []; FILL = 0.35; wool = flat(0.62)
if job == 'twill':                                   # 32 x 32 threads, 2/2 twill, joins up on all four sides
    T = 32; PT = 8; n = (T + 4) * PT + 1; s = np.linspace(-2, T + 2, n); W, F = [], []
    per = T * PT
    for i in range(T):
        for warp in (1, 0):
            z = 0.24 * np.tanh(1.3 * np.sin(np.pi / 2 * (s + i))) / math.tanh(1.3) * (1 if warp else -1)
            sway = np.resize(smooth(per + 1, 1, 7, 0.035)[:-1], n)
            y = np.outer(i + .5 + sway, X if warp else -Y) + np.outer(s, -Y if warp else X) + np.outer(z, Z)
            state = rng.bit_generator.state
            full = yarn(np.outer(np.arange(per + 1) * 0, X), np.tile(X if warp else Y, (per + 1, 1)), np.tile(Z, (per + 1, 1)), 0.54, 2, 14 + rng.integers(0, 3), 130, 0, 0.18, 0.9, None, 0.80)[:, :-1]
            idx = (np.arange(n) - 2 * PT) % per
            st = y[None] + full[:, idx]
            for off in ([0, T] if i < 4 else [0, -T] if i >= T - 4 else [0]):   # neighbours past the edge, so the light joins up too
                (W if warp else F).append(st + off * (X if warp else -Y))
    PARTS = [(add(np.concatenate(W), wool, 0.017), 1), (add(np.concatenate(F), wool, 0.017), 0)]
    light((-0.55, 0.62, 0.62), 3.2, 0.12); shoot(1056, 1056, 33, 16, -16)
if job == 'strand':                                  # one yarn as thick as an arm; joins up end to end
    FILL = 0.6
    L = 14; n = L * 40 + 1; s = np.linspace(0, L, n); O = np.zeros((n, 3)); SY, SZ = np.tile(Y, (n, 1)), np.tile(Z, (n, 1))
    a = yarn(O, SY, SZ, 0.52, 3, 5, 1500, 0, 0.0, 0, None, 1, (0.55, 0.50, 0.8)); a[..., 0] += s
    h = wisps(np.outer(s, X), SY, SZ, 0.50, 2600, 0.9, 0.11); h2 = wisps(np.outer(s, X), SY, SZ, 0.50, 260, 1.5, 0.30)
    k = L * X; PARTS = [(add(np.concatenate([a - k, a, a + k]), wool, 0.0052), 1)] + [(add(np.concatenate([q - k, q, q + k]), wool, 0.0034), 1) for q in (h, h2)]
    light((-0.35, 0.75, 0.55), 3.0, 0.15); shoot(1920, 330, 1920 / L, L / 2, 0)
if job == 'strung':                                  # 32 taut warp ends side by side; joins up on all four sides
    T = 32; n = T * 8 + 1; s = np.linspace(0, T, n); O = np.zeros((n, 3)); SX, SZ = np.tile(X, (n, 1)), np.tile(Z, (n, 1)); G = []
    for i in range(T):
        a = yarn(O, SX, SZ, 0.49, 2, 8 + rng.integers(0, 3), 120, 0, 0.0, 0, None, 1, (0.24, 0.80, 0.4)) + np.outer(i + .5 + smooth(n, 1, 3, .03), X); a[..., 1] -= s
        G += [a, wisps(np.outer(i + .5 + 0 * s, X) - np.outer(s, Y), SX, SZ, 0.46, 60, 0.9, 0.08)]
    for q, w in ((np.concatenate(G[0::2]), .016), (np.concatenate(G[1::2]), .010)): PARTS.append((add(np.concatenate([q + T * Y, q, q - T * Y]), wool, w), 1))
    light((-0.70, 0.35, 0.55), 3.0, 0.12); shoot(640, 640, 20, 16, -16)
if job == 'wind':                                    # 24 turns round a card 8 threads wide
    N, HW = 24, 4.0; n = 141; t = np.linspace(-1, 1, n); G, H = [], []; SY, SZ = np.tile(Y, (n, 1)), np.tile(Z, (n, 1))
    for i in range(N):
        x = HW * 1.02 * np.sin(np.pi / 2 * np.clip(t * 1.0, -1, 1)) ; x = np.sign(t) * HW * 1.02 * (1 - (1 - np.abs(t)) ** 1.5); z = -1.5 * np.clip((np.abs(t) - 0.5) / 0.5, 0, 1) ** 2.4
        y = i + .5 + 0.09 * t + smooth(n, 1, 3, 0.03); pa = np.stack([x, -y, z], 1)
        G.append(yarn(pa, SY, SZ, 0.58, 2, 3 + rng.random(), 190, 0, 0.0, 0, None, 1, (0.26, 0.79, 0.45))); H.append(wisps(pa, SY, SZ, 0.52, 60, 0.8, 0.10))
    PARTS = [(add(np.concatenate(G), wool, 0.017), 1), (add(np.concatenate(H), wool, 0.011), 1)]
    light((-0.45, 0.72, 0.55), 3.0, 0.12); shoot(290, 720, 30, 0, -12)
if job == 'tassel':                                  # eight tassels, each in a lane 6 wide and 22 long
    n = 220; G, H = [], []; SX, SZ = np.tile(X, (n, 1)), np.tile(Z, (n, 1))
    for k in range(8):
        L = 18.6 + rng.random() * 2; s = np.linspace(-1, L, n); g = np.clip(s / 3.4, 0, 1); g = g * g * (3 - 2 * g); w = rng.normal(0, .3)
        pa = np.stack([k * 6 + 3 + w * np.sin(s / 7 + rng.random() * 6) * g + smooth(n, 1, 2, .10) * g, -s, 0 * s], 1)
        turns = 2.7 + rng.random() * .5; ph = rng.random() * 3
        for e in range(6):                           # six ends, spread at the cloth, twisted below it
            ply = e % 2; a = ph + 2 * np.pi * (turns * np.clip(s - 1.0, 0, L - 3.4) / L + ply / 2); b = 2 * np.pi * e / 6 + a * 1.3
            fl = 1 + 0.35 * np.clip((s - L + 2.4) / 2.4, 0, 1) ** 1.5
            u = (1 - g) * (e + .5 - 3) + g * (0.80 * np.cos(a) + 0.55 * np.cos(b)) * fl; v = g * (0.80 * np.sin(a) + 0.55 * np.sin(b)) * fl
            pe = pa + np.outer(u, X) + np.outer(v, Z); y = yarn(pe, SX, SZ, 0.60, 2, 5, 60, 0, 0.0, 0, None, 1, (0.30, 0.74, 0.5))
            y[..., 1] += np.clip((s - L + 1.2) / 1.2, 0, 1)[None] * rng.random((len(y), 1)) * 1.3; G.append(y); H.append(wisps(pe[20:], SX, SZ, .55, 26, .9, .16))
    PARTS = [(add(np.concatenate(G), wool, 0.027), 1), (add(np.concatenate(H), wool, 0.016), 1)]
    light((-0.55, 0.60, 0.60), 3.0, 0.12); shoot(960, 440, 20, 24, -11)
