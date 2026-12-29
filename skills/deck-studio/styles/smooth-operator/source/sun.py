"""One low sun over a flat floor. Solid figures in, two flat outlines out.

A solid is a function: points (n,3) in metres -> distance to its surface (negative inside).
x = right on the slide, y = up the slide, z = towards the viewer. The sun stands at the lower
left: a point z metres up throws its shadow K*z up the slide and K*z*tan(12 deg) to the right.
"""
import math
import numpy as np
K = 1.5; TAN = math.tan(math.radians(12)); F = np.float32

# ---- solids
def cone(a, b, ra, rb=None):                       # a limb: round ends, two radii
    a, b = np.array(a, F), np.array(b, F); rb = ra if rb is None else rb; ab = b - a; L = float(ab @ ab) or 1e-9
    def f(p):
        h = np.clip((p - a) @ ab / L, 0, 1); d = p - a - h[:, None] * ab
        return np.sqrt((d * d).sum(1)) - (ra + (rb - ra) * h)
    return f
def ball(c, r):                                    # an ellipsoid
    c, r = np.array(c, F), np.array(r, F)
    def f(p):
        q = p - c; k0 = np.sqrt(((q / r) ** 2).sum(1)); k1 = np.sqrt(((q / (r * r)) ** 2).sum(1))
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    return f
def box(c, half, r=.01, lean=0):                   # lean turns it in the y-z plane
    c, half = np.array(c, F), np.array(half, F) - r; co, si = math.cos(lean), math.sin(lean)
    def f(p):
        q = p - c; d = np.abs(np.stack([q[:, 0], q[:, 1] * co + q[:, 2] * si, -q[:, 1] * si + q[:, 2] * co], 1)) - half
        return np.sqrt((np.maximum(d, 0) ** 2).sum(1)) + np.minimum(d.max(1), 0) - r
    return f
def wheel(c, R, t):                                # a ring standing in the y-z plane
    c = np.array(c, F)
    def f(p):
        q = p - c; return np.hypot(np.hypot(q[:, 1], q[:, 2]) - R, q[:, 0]) - t
    return f
def disc(c, R, half, r=.008):                      # a flat round: a brim, a wheel lying down
    c = np.array(c, F)
    def f(p):
        q = p - c; d = np.stack([np.hypot(q[:, 0], q[:, 1]) - R + r, np.abs(q[:, 2]) - half + r], 1)
        return np.sqrt((np.maximum(d, 0) ** 2).sum(1)) + np.minimum(d.max(1), 0) - r
    return f
def dome(c, R, h, axis, t=.012):                   # an open umbrella, pointing along axis
    c, w = np.array(c, F), np.array(axis, F) / math.hypot(*axis); u = np.cross([0, 1, 0], w); u /= math.hypot(*u); v = np.cross(w, u); u, v = u.astype(F), v.astype(F)
    def f(p):
        q = p - c; x, y, z = q @ u, q @ v, q @ w; r = np.hypot(x, y); e = np.clip(r / R, 0, 1); a = np.abs(np.sin(np.arctan2(y, x) * 4))
        return np.maximum(np.maximum(z - h * (1 - e ** 2.2) - t, .09 * (1 - (1 - a) ** 2) * e ** 2 - .05 - z) * .6, r - R)
    return f
def soft(parts, k):                                # melt parts together
    def f(p):
        d = parts[0](p)
        for g in parts[1:]:
            e = g(p); h = np.maximum(k - np.abs(d - e), 0) / k; d = np.minimum(d, e) - h * h * k * .25
        return d
    return f
def join(*fs):
    return lambda p: np.minimum.reduce([g(p) for g in fs])
def put(f, yaw=0, at=(0, 0, 0), s=1.0):            # turn on the spot, scale, move
    ca, sa = math.cos(math.radians(yaw)), math.sin(math.radians(yaw)); at = np.array(at, F)
    def g(p):
        q = (p - at) / s; return f(np.stack([q[:, 0] * ca + q[:, 1] * sa, -q[:, 0] * sa + q[:, 1] * ca, q[:, 2]], 1)) * s
    return g

# ---- outlines: for every point of the floor, walk along the light and keep the nearest miss
def walk(f, g, top, dz, lx, ly):
    best = np.full(len(g), 9, F); z = dz * .5
    while z < top + .03:
        p = np.empty((len(g), 3), F); p[:, 0] = g[:, 0] - lx * z; p[:, 1] = g[:, 1] - ly * z; p[:, 2] = z
        i = np.nonzero(np.abs(p[:, 1]) < .95)[0]
        if len(i): best[i] = np.minimum(best[i], f(p[i]))
        z += dz
    return best
def field(f, box4, top, step, dz, lx, ly):
    x0, x1, y0, y1 = box4; m = 5; nx, ny = (math.ceil((b - a) / step / m) * m for a, b in ((x0, x1), (y0, y1)))
    xs, ys = (x0 + np.arange(nx) * step).astype(F), (y0 + np.arange(ny) * step).astype(F); X, Y = np.meshgrid(xs, ys)
    pts = lambda X, Y: np.stack([X.ravel(), Y.ravel()], 1); c = m // 2
    V = walk(f, pts(X[c::m, c::m], Y[c::m, c::m]), top, dz * 1.6, lx, ly).reshape(ny // m, nx // m)
    V = np.repeat(np.repeat(V, m, 0), m, 1); near = np.abs(V) < step * m * 1.6 + dz      # only the edge needs care
    V[near] = walk(f, pts(X[near], Y[near]), top, dz, lx, ly); return xs, ys, V
def contours(xs, ys, V):                           # marching squares
    c = V < 0; c = c[:-1, :-1].astype(int) + 2 * c[:-1, 1:] + 4 * c[1:, 1:] + 8 * c[1:, :-1]; seg = {}
    T = {1: [(3,0)], 2: [(0,1)], 3: [(3,1)], 4: [(1,2)], 5: [(3,0),(1,2)], 6: [(0,2)], 7: [(3,2)], 8: [(2,3)], 9: [(2,0)], 10: [(0,1),(2,3)], 11: [(2,1)], 12: [(1,3)], 13: [(1,0)], 14: [(0,3)]}
    for j, i in zip(*(v.tolist() for v in np.nonzero((c > 0) & (c < 15)))):
        e = ((i, j, 0), (i+1, j, 1), (i, j+1, 0), (i, j, 1))
        for p, q in T[c[j, i]]: seg[e[p]] = e[q]
    def at(k):
        i, j, up = k; i2, j2 = i + 1 - up, j + up; t = V[j, i] / (V[j, i] - V[j2, i2])
        return float(xs[i] + (xs[i2] - xs[i]) * t), float(ys[j] + (ys[j2] - ys[j]) * t)
    out = []
    while seg:
        s, q = seg.popitem(); L = [s]
        while q != s: L.append(q); q = seg.pop(q)
        if len(L) > 14: out.append([at(k) for k in L])
    return out
def thin(L, eps):                                  # drop points that don't change the line
    if len(L) < 3: return L
    P = np.array(L); d = P[-1] - P[0]; n = math.hypot(*d)
    h = np.abs(d[0] * (P[:, 1] - P[0, 1]) - d[1] * (P[:, 0] - P[0, 0])) / n if n > 1e-6 else np.hypot(*(P - P[0]).T)
    k = int(h.argmax()); return [L[0], L[-1]] if h[k] < eps else thin(L[:k+1], eps)[:-1] + thin(L[k:], eps)
def outline(f, box4, top, shadow, step=.008, dz=.012, eps=.0015):
    """SVG path in centimetres, feet at 0,0, y down as on a slide; and its box [x0, y0, x1, y1]."""
    C = contours(*field(f, box4, top, step, dz, K * TAN if shadow else 0, K if shadow else 0)); d = ''
    for L in C:
        m = len(L) // 2; L = thin(L[:m+1], eps)[:-1] + thin(L[m:] + L[:1], eps)[:-1]
        d += 'M' + 'L'.join(f'{x*100:.1f} {-y*100:.1f}' for x, y in L) + 'Z'
    q = np.array([p for L in C for p in L]) * 100
    return d, [round(float(v), 1) for v in (q[:, 0].min(), -q[:, 1].max(), q[:, 0].max(), -q[:, 1].min())]
