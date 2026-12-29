"""An alpine chough (Pyrrhocorax graculus) standing against the sun: black with a blue-green gloss, short yellow bill, red legs, tail well past the wing tips.
out.png samples scale   (transparent; 360 x 260 px at scale 1, feet on the line y = 236)"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
out, S, sc = argv[0], int(argv[1]), float(argv[2])
s = reset(int(360*sc), int(260*sc), S, exposure=.1, film=True); random.seed(2)
U = .01                                                      # the drawing below is in px, feet at (0, 0), bird looks left

def spline(st, n):
    st = np.array(st, float); t = np.linspace(0, len(st)-1, n); i = np.clip(t.astype(int), 0, len(st)-2); u = (t-i)[:, None]
    p = np.vstack([2*st[0]-st[1], st, 2*st[-1]-st[-2]]); a, b, c, d = p[i], p[i+1], p[i+2], p[i+3]
    return .5*(2*b + (c-a)*u + (2*a-5*b+4*c-d)*u**2 + (3*b-a-3*c+d)*u**3)

def loft(name, st, mat, n=70, m=40, ruffle=0.0):
    """st: (x, z, half height across the spine, half width, y) along the spine."""
    q = spline(st, n); tan = np.gradient(q[:, :2], axis=0); tan /= np.linalg.norm(tan, axis=1)[:, None]; v = []
    for (x, z, hh, hw, y), (tx, tz) in zip(q, tan):
        for k in range(m):
            a = 2*math.pi*k/m; c, d = max(hh, .2)*math.cos(a), max(hw, .2)*math.sin(a)
            r = 1 + ruffle*noise.fractal(Vector((x*.05, a*2.2, z*.05)), 1, 2, 4)
            v.append(((x - tz*c*r)*U, (y + d*r)*U, (z + tx*c*r)*U))
    f = [(i*m+k, i*m+(k+1)%m, (i+1)*m+(k+1)%m, (i+1)*m+k) for i in range(n-1) for k in range(m)]
    f += [tuple(range(m-1, -1, -1)), tuple(range((n-1)*m, n*m))]; return mesh(name, v, f, mat)

def feather(x0, z0, x1, z1, w, y, mat, bend=0.0, tilt=0.0):
    """One long quill: a thin vane, curved across, with a rounded tip."""
    n, m = 40, 9; L = math.hypot(x1-x0, z1-z0); tx, tz = (x1-x0)/L, (z1-z0)/L; v = []
    for i in range(n):
        t = i/(n-1); half = w*min(1, .45+t*1.6)*(1 if t < .86 else math.sqrt(max(0, 1-((t-.86)/.14)**2)))+.05
        cx, cz = x0+tx*L*t, z0+tz*L*t - bend*t*t
        for j in range(m):
            q = (j/(m-1)*2-1); v.append(((cx - tz*half*q)*U, (y + 1.8*(1-q*q) + tilt*q)*U*1.0, (cz + tx*half*q)*U))
    return mesh('quill', v, [(i*m+j, i*m+j+1, (i+1)*m+j+1, (i+1)*m+j) for i in range(n-1) for j in range(m-1)], mat)

def plumage(name, scale, stretch):
    k = Mat(name); p = k.n('NewGeometry').outputs['Position']
    mp = k.n('Mapping', {'Vector': p}); mp.inputs['Rotation'].default_value = (0, math.radians(24), 0); mp.inputs['Scale'].default_value = (stretch, 1.4, 1.4)
    vo = k.n('TexVoronoi', {'Vector': mp.outputs[0], 'Scale': scale}).outputs[0]
    m2 = k.n('Mapping', {'Vector': p}); m2.inputs['Rotation'].default_value = (0, math.radians(24), 0); m2.inputs['Scale'].default_value = (4, 60, 60)
    hair = k.n('TexNoise', {'Vector': m2.outputs[0], 'Scale': 1.0, 'Detail': 4}).outputs[0]
    b = k.n('Bump', {'Height': k.math('ADD', k.math('MULTIPLY', vo, .7), k.math('MULTIPLY', hair, .5)), 'Strength': .6, 'Distance': .02})
    fr = k.n('LayerWeight', {'Blend': .35}).outputs[1]
    c = k.n('Mix', {0: fr, 6: (.004, .005, .008, 1), 7: (.010, .030, .042, 1)}, data_type='RGBA').outputs[2]
    return k.done(k.n('BsdfPrincipled', {'Base Color': c, 'Roughness': .38, 'Specular IOR Level': .65, 'Normal': b.outputs[0], 'Coat Weight': .25, 'Coat Roughness': .3}).outputs[0])
down, quill = plumage('down', 13, .55), plumage('quill', 3, .2)
def plain(name, col, rough, sss=.0):
    k = Mat(name); return k.done(k.n('BsdfPrincipled', {'Base Color': (*col, 1), 'Roughness': rough, 'Subsurface Weight': sss, 'Subsurface Radius': (1, .4, .1), 'Subsurface Scale': .05}).outputs[0])
yellow, red, claw, eye = plain('bill', (.95, .50, .015), .3, .5), plain('leg', (.78, .012, .008), .4, .2), plain('claw', (.01, .01, .01), .4), plain('eye', (.012, .006, .003), .05)

# head, breast, body, rump
loft('body', [(-101, 141, 6, 6, 0), (-96, 143, 12, 11, 0), (-86, 146, 18, 16, 0), (-73, 146, 21, 19, 0), (-61, 138, 22.5, 20, 0), (-52, 124, 25, 23, 0), (-43, 108, 31, 29, 0), (-29, 93, 37, 35, 0),
              (-8, 83, 38.5, 37, 0), (16, 76, 35, 33, 0), (40, 70, 27, 26, 0), (62, 64, 18, 18, 0), (84, 57, 10, 12, 0), (100, 52, 5, 8, 0)], down, 110, 60, .035)
# folded wings, then the quills that show below them
for side in (-1, 1):
    y = side*30
    loft('wing', [(-46, 112, 5, 3, side*24), (-38, 108, 17, 7, side*28), (-20, 100, 24, 9, side*32), (6, 89, 25, 9, side*32), (34, 77, 21, 7, side*28), (62, 66, 14, 5, side*22), (90, 55, 7, 3, side*16)], down, 70, 36, .03)
    for i in range(7): feather(10+i*5, 88-i*3.4, 84+i*9.5, 60-i*3.6, 7.5-i*.35, side*(33-i*1.6)-(.9 if side > 0 else 0), quill, 2)
    for i in range(5): feather(-22+i*8, 100-i*4, 40+i*9, 74-i*4.6, 8.5, side*(38-i*.8), quill, 1)
for i in range(7): feather(70, 60-abs(i-3)*.8, 178-abs(i-3)*2.2, 22-abs(i-3)*.9+(i-3)*.7, 7.5, (i-3)*3.4, quill, 3)
# bill: short, a little decurved
loft('upper', [(-97, 145, 5.6, 5, 0), (-105, 144.8, 4.6, 4, 0), (-113, 142.8, 3.2, 2.6, 0), (-120, 139.4, 1.5, 1.2, 0), (-123, 137.2, .4, .4, 0)], yellow, 40, 24)
loft('lower', [(-95, 139, 3.4, 4.2, 0), (-105, 138.8, 2.6, 3.2, 0), (-113, 138, 1.6, 2, 0), (-119, 136.8, .5, .5, 0)], yellow, 40, 24)
bpy.ops.mesh.primitive_uv_sphere_add(radius=3.5*U, location=(-88*U, -14.2*U, 149*U), segments=24, ring_count=16); bpy.context.object.data.materials.append(eye); bpy.ops.object.shade_smooth()
# legs: feathered thigh, bare red tarsus, three toes forward and one back
for x, y, lean in ((-14, -11, -4), (4, 11, 5)):
    loft('thigh', [(x+3, 58, 13, 12, y), (x+2, 46, 10, 9, y), (x+1, 37, 5.5, 5, y), (x+1, 32, 2.5, 2.5, y)], down, 24, 20, .05)
    loft('tarsus', [(x+1, 37, 2.9, 2.9, y), (x+lean*.5, 20, 2.4, 2.4, y), (x+lean, 4, 2.7, 2.7, y), (x+lean, 1.5, 2.4, 2.4, y)], red, 20, 14)
    for dx, dy in ((-21, -8), (-24, 0), (-20, 8), (15, 1)):
        loft('toe', [(x+lean, 3, 2.3, 2.3, y), (x+lean+dx*.5, 3.6, 2.1, 2.1, y+dy*.5), (x+lean+dx*.9, 1.4, 1.7, 1.7, y+dy)], red, 14, 10)
        loft('claw', [(x+lean+dx*.88, 1.6, 1.5, 1.4, y+dy), (x+lean+dx*1.1, .8, .9, .9, y+dy), (x+lean+dx*1.22, -2, .2, .2, y+dy)], claw, 10, 8)

b = s.world.node_tree.nodes['Background']; b.inputs[0].default_value = (.42, .66, 1, 1); b.inputs[1].default_value = .22
sun((-.62, .80, .70), 30, .02, (1, .95, .86))                # the same sun that lights the pit
k = Mat('snow'); m = k.done(k.n('BsdfDiffuse', {'Color': (.16, .20, .28, 1)}).outputs[0]); g = mesh('snow', [(-9, -.25, -.02), (9, -.25, -.02), (9, 9, -.02), (-9, 9, -.02)], [(0, 1, 2, 3)], m, False); g.visible_camera = False
cam = viewcam(24, 0, .6, 0, 3.6); cam.data.shift_x = .22/3.6; cam.data.shift_y = (1.06-.6)/3.6; cam.data.clip_start = .1
render(out)
