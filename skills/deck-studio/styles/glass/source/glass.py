"""One still life behind patterned glass, always the same cup, light and camera.

Blender 5.2:
  Blender -b --factory-startup --python-exit-code 1 -P glass.py -- SHOT OUT.png WIDTH HEIGHT SAMPLES [GLASS] [CM]

SHOT   row     six panes side by side on a shelf (slide 1)
       macro   the cup half behind one low pane (slide 4)
       strip   one pane, cropped to the cup (slide 7); needs GLASS
       steps   one pane, the cup CM centimetres behind it (slide 5); needs GLASS and CM
       edge    a black and white card CM centimetres behind the pane, to measure how far a glass smears
       night   two bathroom windows from outside, after dark (slide 8)
GLASS  Clear | Reed 6 | Reed 20 | Block 16 | Rain | Satin

To test your own object, replace subject(). To add a glass, add a height map to PATTERN: metres of relief at (x, z)."""
import bpy, sys, math
import numpy as np
from mathutils import Vector

arg = sys.argv[sys.argv.index('--') + 1:]
SHOT, OUT, W, H, SAMPLES = arg[0], arg[1], int(arg[2]), int(arg[3]), int(arg[4])
GLASS = arg[5] if len(arg) > 5 else 'Reed 20'
CM = float(arg[6]) if len(arg) > 6 else 8

# ---------------------------------------------------------------- renderer
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.refresh_devices()
for d in prefs.devices: d.use = d.type == 'METAL'
c = sc.cycles
c.device, c.samples, c.use_denoising, c.denoising_use_gpu = 'GPU', SAMPLES, True, True
c.max_bounces, c.transmission_bounces, c.transparent_max_bounces = 16, 14, 16
c.caustics_refractive = c.caustics_reflective = False
c.use_adaptive_sampling, c.adaptive_threshold = True, .02
r = sc.render
r.resolution_x, r.resolution_y, r.filepath = W, H, OUT
r.image_settings.file_format, r.image_settings.color_depth = 'PNG', '16'
sc.view_settings.view_transform, sc.view_settings.exposure = 'Khronos PBR Neutral', -.25

# ---------------------------------------------------------------- materials
def rgb(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v)

def paint(name, colour, rough=.5, **more):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb(colour), 1); b.inputs['Roughness'].default_value = rough
    for k, v in more.items(): b.inputs[k.replace('_', ' ')].default_value = v
    return m

def bumpy(m, scale, dist, strength, kind='ShaderNodeTexNoise'):
    t = m.node_tree; n = t.nodes.new(kind); n.inputs['Scale'].default_value = scale
    if 'Voronoi' in kind: n.feature = 'SMOOTH_F1'; n.inputs['Smoothness'].default_value = 1
    b = t.nodes.new('ShaderNodeBump'); b.inputs['Distance'].default_value = dist; b.inputs['Strength'].default_value = strength
    co = t.nodes.new('ShaderNodeTexCoord'); t.links.new(co.outputs['Object'], n.inputs['Vector'])
    t.links.new(n.outputs[0], b.inputs['Height']); t.links.new(b.outputs[0], t.nodes['Principled BSDF'].inputs['Normal'])
    return m

def glass(rough):
    m = bpy.data.materials.new('glass'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out, g = t.nodes.new('ShaderNodeOutputMaterial'), t.nodes.new('ShaderNodeBsdfGlass')
    g.inputs['Roughness'].default_value, g.inputs['IOR'].default_value, g.inputs['Color'].default_value = rough, 1.5, (.95, .988, .972, 1)
    tr = t.nodes.new('ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (.92, .96, .94, 1)   # shadows stay light
    lp, mix = t.nodes.new('ShaderNodeLightPath'), t.nodes.new('ShaderNodeMixShader')
    t.links.new(lp.outputs['Is Shadow Ray'], mix.inputs[0]); t.links.new(g.outputs[0], mix.inputs[1]); t.links.new(tr.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs['Surface']); return m

peel = bumpy(paint('peel', '#ff7a00', .38, Subsurface_Weight=.12, Subsurface_Scale=.01, Coat_Weight=.2), 560, .0012, .5, 'ShaderNodeTexVoronoi')
cobalt = paint('cup', '#1238c9', .12, Coat_Weight=.6)
twig = paint('twig', '#6b5a2b', .75)
wall_m = bumpy(paint('wall', '#b9cfc6', .92), 55, .0012, .28)
shelf_m = bumpy(paint('shelf', '#efe9df', .55), 160, .0003, .2)
rail_m = paint('rail', '#cfcabd', .4)

def leaf_material():
    """Matt leaf: the midrib and side veins come from a colour stored on the mesh."""
    m = paint('leaf', '#2f7a2a', .62, Coat_Weight=.0); t = m.node_tree
    a = t.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'vein'
    mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    mx.inputs['A'].default_value, mx.inputs['B'].default_value = (*rgb('#2b6f2a'), 1), (*rgb('#7fae5a'), 1)
    t.links.new(a.outputs['Fac'], mx.inputs['Factor']); t.links.new(mx.outputs['Result'], t.nodes['Principled BSDF'].inputs['Base Color'])
    return m
leaf_m = leaf_material()

# ---------------------------------------------------------------- shapes
def mesh(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = smooth
    return o

def quads(nu, nv, o=0): return [(o+j*nu+i, o+j*nu+i+1, o+(j+1)*nu+i+1, o+(j+1)*nu+i) for j in range(nv-1) for i in range(nu-1)]

def turned(profile, mat, name, n=96):
    v = [(rr*math.cos(2*math.pi*k/n), rr*math.sin(2*math.pi*k/n), z) for rr, z in profile for k in range(n)]
    return mesh(name, v, [(j*n+k, j*n+(k+1) % n, (j+1)*n+(k+1) % n, (j+1)*n+k) for j in range(len(profile)-1) for k in range(n)], mat)

def box(x0, x1, y0, y1, z0, z1, mat, bevel=.0015):
    v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    o = mesh('box', v, [(0,1,3,2), (4,6,7,5), (0,4,5,1), (2,3,7,6), (0,2,6,4), (1,5,7,3)], mat, False)
    b = o.modifiers.new('b', 'BEVEL'); b.width, b.segments = bevel, 3; return o

# ---------------------------------------------------------------- the glasses: relief in metres at (x, z)
def reed(u, pitch, depth):                                   # convex flutes, each an arc of a circle
    rad = (pitch*pitch/4 + depth*depth) / (2*depth); x = (u % pitch) - pitch/2
    return np.sqrt(np.maximum(rad*rad - x*x, 0)) - (rad - depth)

def ripple(x, z, sx, sz, seed):
    g = np.random.default_rng(seed).random((80, 80)); u, v = x/sx + 20, z/sz + 20
    i, j = np.floor(u).astype(int) % 79, np.floor(v).astype(int) % 79; fu, fv = u - np.floor(u), v - np.floor(v)
    fu, fv = [f*f*f*(f*(6*f - 15) + 10) for f in (fu, fv)]
    return (g[j, i]*(1-fu) + g[j, i+1]*fu)*(1-fv) + (g[j+1, i]*(1-fu) + g[j+1, i+1]*fu)*fv

PATTERN = {
    'Clear': lambda x, z: x*0,
    'Reed 6': lambda x, z: reed(x, .006, .0011),
    'Reed 20': lambda x, z: reed(x, .020, .0034),
    'Block 16': lambda x, z: reed(x, .016, .0021) + reed(z, .016, .0021),
    'Rain': lambda x, z: .0052*ripple(x + .012*ripple(x, z, .05, .09, 5), z, .013, .075, 2) + .0016*ripple(x, z, .006, .03, 9),
    'Satin': lambda x, z: x*0}
THICK = {'Clear': 6, 'Reed 6': 6, 'Reed 20': 8, 'Block 16': 8, 'Rain': 10, 'Satin': 6}   # mm over all, as in the table on slide 7
SATIN = .20                                                  # roughness; see README for the smear it gives

def pane(name, cx, w, h, z0, step=.00055, y=0):
    flat, both = name in ('Clear', 'Satin'), name in ('Block 16', 'Rain')
    nu, nv = (2, 2) if flat else (int(w/step), int(h/(step if both else .02)) or 2)
    X, Z = np.meshgrid(np.linspace(-w/2, w/2, nu), np.linspace(0, h, max(nv, 2))); nv = max(nv, 2)
    relief = PATTERN[name](X, Z); thick = THICK[name]/1000 - relief.max()
    front = np.stack([X + cx, y - relief - thick/2, Z + z0], -1).reshape(-1, 3)
    back = np.stack([X + cx, X*0 + y + thick/2, Z + z0], -1).reshape(-1, 3); n = nu*nv
    f = quads(nu, nv) + [q[::-1] for q in quads(nu, nv, n)]; faces = len(f); t = (nv-1)*nu
    f += [(t+i, t+i+1, n+t+i+1, n+t+i) for i in range(nu-1)] + [(i+1, i, n+i, n+i+1) for i in range(nu-1)]
    f += [((j+1)*nu, j*nu, n+j*nu, n+(j+1)*nu) for j in range(nv-1)] + [(j*nu+nu-1, (j+1)*nu+nu-1, n+(j+1)*nu+nu-1, n+j*nu+nu-1) for j in range(nv-1)]
    o = mesh(name, np.concatenate([front, back]), f, glass(SATIN if name == 'Satin' else 0))
    for p in o.data.polygons: p.use_smooth = p.index < faces
    e = o.modifiers.new('e', 'EDGE_SPLIT'); e.split_angle = math.radians(50); return o

# ---------------------------------------------------------------- the subject: a blue cup and two clementines
def leaf(parent, z, angle, length, lift, width=.019):
    nu, nv, verts, vein = 25, 61, [], []
    for j in range(nv):
        t = j/(nv-1); half = width*math.sin(math.pi*t**.82)**.85 + 1e-4 if 0 < t < 1 else 1e-4
        for i in range(nu):
            s = (i/(nu-1) - .5)*2; along = .004 + t*length
            up = lift*math.sin(t*2.2) + .32*abs(s)*half - .10*half*s*s + .0012*math.sin(t*20 + 2*s)*abs(s)
            verts.append((along*math.cos(angle) - s*half*math.sin(angle), along*math.sin(angle) + s*half*math.cos(angle), z + up))
            rib = max(0, 1 - abs(s)*half/.0009); side = max(0, 1 - abs(((t*9 - abs(s)*.9) % 1) - .5)/.09)*.35*(1 - abs(s))
            vein.append(min(1, rib + side))
    o = mesh('leaf', verts, quads(nu, nv), leaf_m); o.parent = parent
    a = o.data.attributes.new('vein', 'FLOAT', 'POINT'); a.data.foreach_set('value', vein)
    m = o.modifiers.new('s', 'SOLIDIFY'); m.thickness = .0006

def fruit(x, y, z, rad, turn, leaves):
    prof = [(max(1e-5, rad*math.sin(t)), -rad*.90*math.cos(t) - (.0035*math.exp(-((math.pi-t)/.22)**2) if t > 2 else 0)) for t in np.linspace(.001, math.pi-.001, 64)]
    o = turned(prof, peel, 'fruit'); o.location = (x, y, z + rad*.9); o.rotation_euler = turn
    for angle, length, lift in leaves: leaf(o, rad*.88, angle, length, lift)
    s = turned([(.0024, rad*.84), (.0018, rad*.84+.012), (.0021, rad*.84+.0165), (.0001, rad*.84+.017)], twig, 'twig', 14); s.parent = o

def subject(x, y, z=0):
    cup = turned([(.0001, 0), (.026, 0), (.028, .003), (.036, .030), (.0415, .062), (.0425, .0665), (.041, .0672), (.0395, .062), (.034, .030), (.026, .008), (.0001, .007)], cobalt, 'cup')
    cup.location = (x, y, z)
    fruit(x+.002, y, z+.038, .037, (.18, -.12, .4), [(2.6, .064, .028), (.35, .066, .022), (1.75, .05, .036)])
    fruit(x+.062, y+.012, z, .031, (.35, .5, 1.2), [])

# ---------------------------------------------------------------- light and camera
def light(kind, at, to, energy, size, colour=(1, 1, 1)):
    l = bpy.data.lights.new('l', kind); l.energy, l.color = energy, colour
    if kind == 'AREA': l.shape = 'RECTANGLE'; l.size, l.size_y = size
    elif kind == 'SUN': l.angle = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o

def sky(colour, strength):
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    b = w.node_tree.nodes['Background']; b.inputs[0].default_value, b.inputs[1].default_value = (*colour, 1), strength

def look(at, to, lens, sx=0, sy=0):
    cam = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', cam); sc.collection.objects.link(o); sc.camera = o
    o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    cam.lens, cam.shift_x, cam.shift_y = lens, sx, sy; cam.clip_end = 50

def daylight():
    sky((.80, .88, 1), .30)
    light('SUN', (-1.9, -1.15, 1.45), (0, .1, 0), 5.2, math.radians(.9), (1, .90, .76))
    light('AREA', (1.4, -1.8, .9), (0, 0, .1), 7, (.5, 1.6), (.85, .92, 1))

# ---------------------------------------------------------------- shots
FAR = 7.0                                                    # a long lens, so every pane is seen square on
if SHOT == 'row':
    daylight(); PITCH = .1735
    box(-3, 3, .30, .40, -1, 2.5, wall_m, .0001); box(-3, 3, -.10, .30, -.30, 0, shelf_m, .002)
    for i, name in enumerate(PATTERN):
        x = (i - 2.5)*PITCH; pane(name, x, .163, .222, .002, .0004)
        subject(x*(FAR + CM/100)/FAR - .012, CM/100)
    look((0, -FAR, .62), (0, 0, .117), 1710*36*FAR/1920)
elif SHOT == 'macro':
    daylight(); box(-3, 3, .30, .40, -1, 2.5, wall_m, .0001); box(-3, 3, -.60, .30, -.035, 0, shelf_m)
    pane(GLASS, .05, .80, .082, 0, .0003); subject(-.004, CM/100)
    look((-.085, -.52, .205), (.052, .03, .078), 58)
elif SHOT == 'strip':
    daylight(); box(-3, 3, .30, .40, -1, 2.5, wall_m, .0001); box(-3, 3, -.16, .30, -.035, 0, shelf_m)
    pane(GLASS, 0, .60, .30, -.02, .0004); subject(-.012, CM/100)
    look((0, -FAR, .35), (.025, 0, .052), 36*FAR/.44)            # .44 m of pane across the picture
elif SHOT == 'steps':
    daylight(); back = 1.45
    box(-4, 4, back, back+.1, -1, 3, wall_m, .0001); box(-4, 4, -.16, back, -.035, 0, shelf_m)
    pane(GLASS, 0, .70, .34, -.02, .0004); subject(-.012, CM/100)
    look((0, -FAR, .20), (.02, 0, .062), 36*FAR/.33)            # .33 m of pane across the picture
elif SHOT == 'edge':
    sky((0, 0, 0), 0); d = CM/100
    for x0, x1, v in ((-2, 0, 1), (0, 2, 0)):
        m = paint('card', '#000000', 1, Emission_Color=(1, 1, 1, 1), Emission_Strength=v); m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
        mesh('card', [(x0, d, -2), (x1, d, -2), (x1, d, 2), (x0, d, 2)], [(0, 1, 2, 3)], m, False)
    pane(GLASS, 0, 1.4, .34, -.10); sc.view_settings.view_transform, sc.view_settings.exposure = 'Raw', 0
    look((0, -FAR, 0), (0, 0, 0), 36*FAR/.80)                # .80 m of pane across the picture
elif SHOT == 'night':                                        # two windows, each .50 x 1.00 m, z = 0 at the sill
    sky((.16, .34, .42), .50)
    light('AREA', (-3.5, -3, 2.6), (.4, 0, .4), 75, (1.2, 1.2), (.62, .85, 1))
    outside = bumpy(paint('outside', '#17383a', .85), 70, .002, .35); inside = paint('inside', '#e9dcc0', .8)
    timber = paint('timber', '#f1ece0', .45); slat = paint('slat', '#fff4e0', .9, Transmission_Weight=.55)
    X = (.42, 1.08); D, Hh = .06, 1.00                      # window centres, reveal depth, height
    edges = [-4] + [v for x in X for v in (x-.25, x+.25)] + [4]
    for a, b in zip(edges[::2], edges[1::2]): box(a, b, 0, .10, -2, 3, outside, .0001)
    for x in X:
        box(x-.2501, x+.2501, 0, .10, -2, 0, outside, .0001); box(x-.2501, x+.2501, 0, .10, Hh, 3, outside, .0001)
        for a, b, lo, hi in ((x-.25, x-.215, 0, Hh), (x+.215, x+.25, 0, Hh), (x-.25, x+.25, Hh-.035, Hh), (x-.25, x+.25, 0, .035)): box(a, b, .035, .095, lo, hi, timber, .003)
        box(x-.29, x+.29, -.045, .06, -.035, 0, timber, .004)
        for a, b, y0, y1, lo, hi in ((x-.37, x+.37, 1.7, 1.75, -1.2, 1.5), (x-.37, x-.36, .1, 1.75, -1.2, 1.5), (x+.36, x+.37, .1, 1.75, -1.2, 1.5), (x-.37, x+.37, .1, 1.75, 1.5, 1.52), (x-.37, x+.37, .1, 1.75, -1.22, -1.2)): box(a, b, y0, y1, lo, hi, inside, .0001)
        light('AREA', (x+.1, 1.0, 1.42), (x, .5, 0), 13, (.3, .3), (1, .72, .42))
        light('POINT', (x-.1, .22 if x > X[0] else .75, 1.02 if x > X[0] else .55), (x, 0, 0), 4.5, .05, (1, .74, .46))
    x = X[0]
    for k in range(36):                                      # the blind: 36 slats, like the chart on slide 2
        o = box(x-.212, x+.212, -.011, .011, -.0006, .0006, slat, .0002); o.location = (0, .135, .965 - (k+.5)*.0258); o.rotation_euler = (math.radians(64), 0, 0)
    x = X[1]
    pane('Reed 20', x, .43, .93, .035, .0005, y=.065)
    box(x-.22, x+.22, .10, .20, -.02, .035, timber, .002); subject(x+.075, .145, .035)
    # somebody at the basin, forty centimetres behind the glass
    skin, hair, robe = paint('skin', '#b5703f', .5), paint('hair', '#1d1512', .6), paint('robe', '#1238c9', .85)
    py = .065 + .40 + .09
    def ball(cx, cy, cz, rx, ry, rz, m):
        o = turned([(max(1e-4, math.sin(t)), -math.cos(t)) for t in np.linspace(.001, math.pi-.001, 40)], m, 'ball', 48); o.location = (cx, cy, cz); o.scale = (rx, ry, rz); return o
    ball(x-.03, py, .60, .075, .092, .115, skin); ball(x-.03, py+.022, .635, .084, .092, .105, hair)
    turned([(.05, .40), (.05, .55)], skin, 'neck').location = (x-.03, py, 0)
    o = turned([(.20, -1.0), (.19, 0), (.205, .25), (.20, .36), (.15, .425), (.06, .455), (.001, .46)], robe, 'robe'); o.location = (x-.03, py+.01, 0); o.scale = (1, .6, 1)
    look((.30, -FAR, .9), (.30, 0, .50), 36*FAR/2.4)
bpy.ops.render.render(write_still=True)
print('DONE', SHOT, GLASS, CM)
