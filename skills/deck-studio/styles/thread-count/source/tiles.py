"""Turn neutral renders into pieces the page can dye: images/<name>-relief.webp and images/<name>-mask.webp (white = yarn).
   python3 tiles.py <renders-dir> <job> [job...]     fine and tweed need no render."""
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
R = lambda f: np.asarray(Image.open(f)).astype('float32') / 65535
def save(name, L, m, q=45, mq=45, wrap=0):
    """L: light, 1 = the yarn's own colour. Written so that hard-light over a flat dye gives dyed wool: 50% grey keeps the dye.
    wrap: pixels of the opposite edge repeated all round, so a browser never blends a tile's edge with nothing."""
    if wrap: L, m = np.pad(L, wrap, 'wrap'), np.pad(m, wrap, 'wrap')
    g = np.clip(L, 0, None) ** (1 / 2.2); g = np.where(g > 1, 1 + .5 * np.tanh((g - 1) / .5) * .7, g) * 127.5   # wool never glitters
    for kind, a, k in (('relief', g, q), ('mask', np.clip(m, 0, 1) * 255, mq)):
        im = Image.fromarray(a.astype('uint8'))
        im.convert('RGB').save(f'../images/{name}-{kind}.webp', quality=k, method=6)

def heal(a, repeat, core=7, soft=9):
    """Hide the cut where a rendered tile meets its own far edge: lay a soft strip over it, taken one whole weave repeat away."""
    for ax in (0, 1):
        n = a.shape[ax]; c = np.roll(a, n // 2, ax); d = np.abs(np.arange(n) - n / 2 + .5)
        k = np.clip((core + soft - d) / soft, 0, 1); k = k * k * (3 - 2 * k); k = k[:, None] if ax == 0 else k[None]
        a = np.roll(c * (1 - k) + np.roll(c, repeat, ax) * k, -(n // 2), ax)
    return a

def wool(src, name, ref=88, edge=.12):
    s = R(f'{src}/{name}-shade.png'); m = R(f'{src}/{name}-mask.png')
    if name == 'twill': return s / np.percentile(s, ref), m
    L = s / np.maximum(m, edge); L = L / np.percentile(L[m > .9], ref)
    fill = G(L * (m > .5), 6) / np.maximum(G((m > .5) * 1., 6), .02)   # no black halo where the yarn stops
    return np.where(m > .3, L, fill), m

def tweed(n=512):
    """plain ground: heather-mixture wool, pink and blue flecks around middle grey"""
    r = np.random.default_rng(1); f = lambda sy, sx: (lambda a: a / a.std())(G(r.standard_normal((n, n)).astype('f4'), (sy, sx), mode='wrap'))
    y, x = np.mgrid[0:n, 0:n]; t = 127.5 + 6 * f(.7, .7) + 4 * np.where(((x + y) // 4) % 2 == 0, 1, -1)
    p, b = f(2.0, .9), f(.9, 2.2); t = t[..., None] + 5 * p[..., None] * np.array([1, .25, .35]) + 5 * b[..., None] * np.array([-.2, .25, 1.])
    Image.fromarray(np.clip(t, 0, 255).astype('uint8')).save('../images/tweed.webp', quality=58, method=6)

def fine(T=96, P=9):
    """The same twill small: T threads at P pixels, for cloth where a thread is 4 to 10 px on the slide."""
    rng = np.random.default_rng(3); k = 2; Q = P * k; n = T * Q
    def noise(sy, sx, seed): r = G(np.random.default_rng(seed).standard_normal((n, n)).astype('f4'), (sy, sx), mode='wrap'); return r / r.std()
    y, x = np.mgrid[0:n, 0:n].astype('f4'); i, j = (x // Q).astype(int), (y // Q).astype(int); fx, fy = (x % Q) / Q - .5, (y % Q) / Q - .5
    d = (i + j) % 4; up = d < 2
    along = np.where(up, (np.where(d == 0, 0, 1) + fy + .5) / 2, (np.where(d == 2, 0, 1) + fx + .5) / 2); cross = np.where(up, fx, fy)
    h = np.sqrt(np.clip(1 - (cross * 1.92) ** 2, 0, 1)) * (.42 + .58 * np.sin(np.pi * np.clip(along, 0, 1)) ** .7)
    tw = np.where(up, y * .85 + x * .75, x * .85 - y * .75); h += .085 * np.sin(tw * 2 * np.pi / (Q * .44)) * (h > .05)
    fib = np.where(up, noise(Q * .36, .8, 4), noise(.8, Q * .36, 5)); h = G(h + .05 * fib, .8, mode='wrap')
    gy, gx = np.gradient(h); g = 3. * Q / 14; nz = 1 / np.sqrt(1 + (gx * g) ** 2 + (gy * g) ** 2)
    lam = np.clip((gx * g * .50 + gy * g * .56 + .66) * nz, 0, 1.3); occ = np.clip(.30 + .85 * h, .2, 1.1)
    yarn = 1 + .07 * np.where(up, rng.standard_normal(T)[i], rng.standard_normal(T)[j])
    L = (.22 + 1.12 * lam * occ) * (1 + .16 * fib) * yarn
    box = lambda a: a.reshape(T * P, k, T * P, k).mean((1, 3))
    return box(L), box(up.astype('f4'))

if __name__ == '__main__':
    src = sys.argv[1]
    for job in sys.argv[2:]:
        if job == 'tweed': tweed()
        elif job == 'fine': L, m = fine(); save(job, (L * .94) ** 2.2, m, wrap=9)
        elif job in ('strand', 'wind', 'strung'): L, m = wool(src, job); save(job, L ** .75, m, wrap=20 if job == 'strung' else 0)   # soft light on thick yarn
        elif job == 'shuttle': Image.open(f'{src}/shuttle.png').save('../images/shuttle.webp', quality=82, alpha_quality=80, method=6)
        elif job == 'twill': save(job, *(heal(a, a.shape[0] // 8) for a in wool(src, job)), q=40, mq=35, wrap=33)   # four threads repeat, 32 to a tile
        else: save(job, *wool(src, job), q=40, mq=35)
