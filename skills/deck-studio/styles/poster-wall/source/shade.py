"""shade.webp: the shadow of an olive tree that stands out of the picture, upper left. Clear dark blue, to lay over a whole wall.
Leaves near the wall throw sharp shadows, high ones soft: each depth is drawn and blurred by itself. Run: python3 shade.py"""
from light import *
from PIL import ImageDraw
W, H = 1500, 860; r = np.random.default_rng(23); thru = np.ones((H, W), 'f4')
def twig(d, x, y, a, n, size):
    for i in range(n):
        q, p = x, y; go = size * r.uniform(0.22, 0.5); x += np.cos(a) * go; y += np.sin(a) * go; a += r.normal(0, 0.2)
        d.line([q, p, x, y], fill=0, width=int(max(2, size * 0.04)))
        for side in (-1, 1):
            if r.random() < 0.22: continue
            b = a + side * r.uniform(0.15, 1.25); L = size * r.uniform(0.55, 1.15); wd = L * r.uniform(0.06, 0.15)      # leaves turn, so some show thin
            t = np.linspace(0, 1, 12); half = wd * np.sin(np.pi * t ** 0.85); sag = r.normal(0, 0.10) * L * t * t
            ax = x + np.cos(b) * L * t - np.sin(b) * sag; ay = y + np.sin(b) * L * t + np.cos(b) * sag; nx, ny = -np.sin(b), np.cos(b)
            d.polygon([*zip(ax + nx * half, ay + ny * half), *zip((ax - nx * half)[::-1], (ay - ny * half)[::-1])], fill=0)
for blur, count, size, reach in ((8, 11, 96, 1.0), (13, 15, 104, 0.95), (22, 12, 128, 0.80)):
    im = Image.new('L', (W, H), 255); d = ImageDraw.Draw(im)
    for _ in range(count):
        t = r.uniform(0, 1) ** 0.8; x = t * W * 0.70 * reach - 90; y = r.uniform(-150, 40) if r.random() < 0.62 else r.uniform(0, H * 0.42 * reach) * (1 - t)
        twig(d, x, y, r.normal(0.8, 0.7), r.integers(4, 9), size)
    thru *= gaussian_filter(np.asarray(im, 'f4') / 255, blur * 0.72)
yy, xx = np.mgrid[0:H, 0:W]; gone = 1 - step(np.hypot(xx / W, yy / H * 0.9), 0.62, 0.98)
a = (1 - thru) * gone * 0.50; o = np.zeros((H, W, 4), 'f4'); o[..., :3] = (14, 25, 64); o[..., 3] = np.round(a * 127) * 2
Image.fromarray(o.astype('u1'), 'RGBA').save('../images/shade.webp', quality=60, alpha_quality=100, method=6)
