"""A small X-ray machine: numpy and Pillow, no 3D program.

An X-ray picture is only a sum. For every pixel, add up how much of each material the ray went
through, then let that much light through. So an object is a list of (material, thickness map)
and each shape below returns a thickness map as seen from straight above.

Units: one object unit is `s.px` pixels; x runs right, y runs up, z runs toward you.
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

# light swallowed per unit of thickness, for linear red, green and blue
ORG = np.array([0.020, 0.567, 1.310])  # cloth, paper, wood, food, plastic: orange
INO = np.array([0.851, 0.230, 0.874])  # glass, thick plastic, mixed things: green
MET = np.array([1.715, 1.050, 0.350])   # metal: blue, and black where nothing gets through


class Scan:
    """A sheet w by h units, origin in the middle, that shapes are added to."""
    def __init__(s, w, h, px=150, ss=2):
        s.px, s.ss = px, ss
        s.W, s.H = int(round(w * px)) * ss, int(round(h * px)) * ss
        k = px * ss
        s.k = k
        x = (np.arange(s.W) + .5 - s.W / 2) / k
        y = -(np.arange(s.H) + .5 - s.H / 2) / k
        s.X, s.Y = np.meshgrid(x.astype('f4'), y.astype('f4'))
        s.od = np.zeros((s.H, s.W, 3), 'f4')

    # placing -----------------------------------------------------------------
    def local(s, at=(0, 0), rot=0, scale=1):
        """coordinates of every pixel as seen by an object placed, turned and scaled"""
        a = np.radians(rot); c, n = np.cos(a), np.sin(a)
        x, y = s.X - at[0], s.Y - at[1]
        return (x * c + y * n) / scale, (-x * n + y * c) / scale

    def add(s, mat, dens, thick):
        s.od += (thick * dens)[..., None] * mat.astype('f4')

    # shapes, each returning a thickness map ------------------------------------
    def poly(s, pts, p, depth, bevel=0, holes=()):
        """a flat plate cut to an outline"""
        m = s._mask(pts, p)
        for h in holes: m = m * (1 - s._mask(h, p))
        if bevel:
            d = np.minimum(distance_transform_edt(m > .5) / s.k / p[2], bevel)
            return m * (depth - 2 * bevel + 2 * np.sqrt(np.maximum(bevel**2 - (bevel - d)**2, 0)))
        return m * depth

    def _mask(s, pts, p):
        at, rot, sc = p[:3] if len(p) == 3 else p
        a = np.radians(rot); c, n = np.cos(a), np.sin(a)
        q = [(((x * c - y * n) * sc + at[0]) * s.k + s.W / 2,
              s.H / 2 - ((x * n + y * c) * sc + at[1]) * s.k) for x, y in pts]
        im = Image.new('L', (s.W, s.H)); ImageDraw.Draw(im).polygon(q, fill=255)
        return np.asarray(im, 'f4') / 255

    def box(s, w, h, d, p, r=.05, wall=None):
        """a rounded box; give `wall` for a hollow one"""
        x, y = s.local(p[0], p[1], p[2])
        def solid(w, h, d, r):
            z = min(r, d / 2, w / 2, h / 2)
            qx, qy = np.abs(x) - w / 2 + r, np.abs(y) - h / 2 + r
            e = -(np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r)
            e = np.clip(e, 0, z)
            return np.where(e > 0, d - 2 * z + 2 * np.sqrt(np.maximum(z * z - (z - e)**2, 0)), 0)
        t = solid(w, h, d, r)
        return t - solid(w - 2 * wall, h - 2 * wall, d - 2 * wall, max(r - wall, .001)) if wall else t

    def lathe(s, prof, p):
        """turned on a lathe lying down: closed outline of (along, radius)"""
        x, y = s.local(*p); t = np.zeros_like(x); n = len(prof)
        for i in range(n):
            (x0, r0), (x1, r1) = prof[i], prof[(i + 1) % n]
            if abs(x1 - x0) < 1e-9: continue
            lo, hi = min(x0, x1), max(x0, x1)
            m = (x >= lo) & (x < hi)
            r = r0 + (r1 - r0) * (x[m] - x0) / (x1 - x0)
            t[m] += np.sign(x1 - x0) * 2 * np.sqrt(np.maximum(r * r - y[m]**2, 0))
        return np.abs(t)

    def spin(s, prof, p):
        """turned on a lathe standing up, seen from above: closed outline of (height, radius)"""
        x, y = s.local(*p); q = np.hypot(x, y); t = np.zeros_like(x); n = len(prof)
        for i in range(n):
            (z0, r0), (z1, r1) = prof[i], prof[(i + 1) % n]
            if abs(r1 - r0) < 1e-9: continue
            m = (q >= min(r0, r1)) & (q < max(r0, r1))
            t[m] += np.sign(r1 - r0) * (z0 + (z1 - z0) * (q[m] - r0) / (r1 - r0))
        return np.abs(t)

    def tube(s, pts, r, p, bore=0, closed=False):
        """a wire, pipe or strap along a path"""
        x, y = s.local(*p); d = np.full_like(x, 9e9); P = list(pts) + ([pts[0]] if closed else [])
        for (ax, ay), (bx, by) in zip(P, P[1:]):
            vx, vy = bx - ax, by - ay; L = vx * vx + vy * vy or 1e-9
            pad = r * 1.1
            m = (x > min(ax, bx) - pad) & (x < max(ax, bx) + pad) & (y > min(ay, by) - pad) & (y < max(ay, by) + pad)
            u = np.clip(((x[m] - ax) * vx + (y[m] - ay) * vy) / L, 0, 1)
            d[m] = np.minimum(d[m], np.hypot(x[m] - ax - u * vx, y[m] - ay - u * vy))
        t = 2 * np.sqrt(np.maximum(r * r - d * d, 0))
        return t - 2 * np.sqrt(np.maximum(bore * bore - d * d, 0)) if bore else t

    def blob(s, field, p, depth, wall=None):
        """anything rounded: field(x, y, z) > 0 inside, same front and back. `wall` makes it hollow."""
        x, y = s.local(*p)
        def half(level):                                # how far up the skin is, found by halving
            lo, hi = np.zeros_like(x), np.full_like(x, depth)
            for _ in range(13):
                m = (lo + hi) / 2; f = field(x, y, m) > level; lo, hi = np.where(f, m, lo), np.where(f, hi, m)
            return np.where(field(x, y, 0 * x) > level, (lo + hi) / 2, 0)
        t = half(0)
        return 2 * (t - half(wall) if wall else t)

    # pictures ------------------------------------------------------------------
    def light(s):
        t = np.exp(-np.maximum(s.od, 0))
        t = t.reshape(s.H // s.ss, s.ss, s.W // s.ss, s.ss, 3).mean((1, 3))
        return np.where(t < .0031308, t * 12.92, 1.055 * np.maximum(t, 1e-9)**(1 / 2.4) - .055)

    def cutout(s, path, q=86, trim=True):
        """transparent: exact on white, and darker where two of them overlap"""
        c = s.light(); a = 1 - c.min(2)
        rgb = np.clip((c - (1 - a[..., None])) / np.maximum(a[..., None], 1e-4), 0, 1)
        im = Image.fromarray((np.dstack([rgb, a]) * 255 + .5).astype('u1'), 'RGBA')
        if trim: im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 3 else 0).getbbox())
        im.save(path, quality=q, method=6, alpha_quality=92)
        return im.size


def smooth(x0, x1, r0, r1, n=16):
    return [(x0 + (x1 - x0) * i / n, r0 + (r1 - r0) * (.5 - .5 * np.cos(np.pi * i / n))) for i in range(n + 1)]

def shoulder(x, r, b, n=10):
    return [(x + b - b * np.cos(np.pi / 2 * i / n), r - b + b * np.sin(np.pi / 2 * i / n)) for i in range(n + 1)]

def arc(cx, cy, r, a0, a1, n=24):
    return [(cx + r * np.cos(np.radians(a0 + (a1 - a0) * i / n)), cy + r * np.sin(np.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

def cog(r, teeth, cx=0, cy=0):
    return [(cx + (r if i % 4 in (0, 1) else r * .86) * np.cos(2 * np.pi * i / teeth / 4),
             cy + (r if i % 4 in (0, 1) else r * .86) * np.sin(2 * np.pi * i / teeth / 4)) for i in range(teeth * 4)]
