"""A wall is nearly flat, so it needs no 3D program: describe it as a height map and light it here.
Heights are in stage pixels. The sun stands high on the left and rakes the wall, as in every picture of the set."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
SUN = np.array([-0.62, -0.56, 0.42]); SUN = SUN / np.linalg.norm(SUN)   # x right, y down, z towards you

def fbm(shape, size, seed, rough=1.0, stretch=(1, 1)):
    """cloudy noise, mean 0 and spread 1; size = largest feature in pixels, rough = falloff (higher is smoother)"""
    h, w = shape; r = np.random.default_rng(seed)
    f = np.fft.rfft2(r.standard_normal((h, w)).astype('f4'))
    ky = np.fft.fftfreq(h)[:, None] * stretch[1]; kx = np.fft.rfftfreq(w)[None] * stretch[0]
    k = np.hypot(kx, ky); f *= 1 / (1 + (k * size) ** 2) ** ((1 + rough) / 2)
    n = np.fft.irfft2(f, (h, w)).astype('f4'); n -= n.mean(); return n / n.std()

def line(n, size, seed, rough=1.0):
    """the same noise along one line, for tears and edges"""
    r = np.random.default_rng(seed); f = np.fft.rfft(r.standard_normal(n * 2)); k = np.fft.rfftfreq(n * 2)
    f /= (1 + (k * size) ** 2) ** ((1 + rough) / 2); a = np.fft.irfft(f, n * 2)[:n]; return (a - a.mean()) / a.std()

def moved(a, dx, dy):
    """a seen from (dx,dy) pixels away; edges repeat"""
    h, w = a.shape; dx = int(round(dx)); dy = int(round(dy))
    return a[np.clip(np.arange(h) + dy, 0, h - 1)][:, np.clip(np.arange(w) + dx, 0, w - 1)]

def light(height, scale=1.0, reach=260, soft=0.02):
    """returns sun (0..1.x, 1 = flat paper in full sun) and sky (0..1) for a height map; scale = pixels per stage pixel"""
    h = height * scale; gy, gx = np.gradient(h)
    sun = np.clip((-gx * SUN[0] - gy * SUN[1] + SUN[2]) / np.sqrt(gx**2 + gy**2 + 1), 0, None) / SUN[2]
    flat = np.hypot(SUN[0], SUN[1]); rise = SUN[2] / flat; ux, uy = SUN[0] / flat, SUN[1] / flat
    lit = np.ones_like(h); t = 1.0; top = float(h.max() - h.min())
    while t < min(reach * scale, top / rise + 2):
        over = moved(h, ux * t, uy * t) - h - t * rise
        lit = np.minimum(lit, np.clip(0.5 - over / (0.5 + 2 * soft * t), 0, 1)); t *= 1.09; t += 0.35
    sky = np.zeros_like(h)
    for a in np.arange(8) * np.pi / 4:
        hor = np.zeros_like(h)
        for t in (1.5, 4, 9, 20, 42): hor = np.maximum(hor, (moved(h, np.cos(a) * t * scale, np.sin(a) * t * scale) - h) / (t * scale))
        sky += 1 - hor / np.sqrt(1 + hor**2)
    return (sun * lit).astype('f4'), (sky / 8).astype('f4')

def picture(albedo, height, scale=1.0, out=(1920, 1080), sunny=(1.0, 0.93, 0.80), blue=(0.21, 0.27, 0.40), gain=1.0):
    """colour (linear, h w 3) + height map -> picture"""
    sun, sky = light(height, scale)
    e = sun[..., None] * np.array(sunny, 'f4') * 0.86 + sky[..., None] * np.array(blue, 'f4')
    c = albedo * e; warm = np.stack([gaussian_filter(c[..., i], 14 * scale) for i in range(3)], -1)
    c = c + albedo * warm * (1 - sky[..., None]) * 0.9
    return save_ready(c * gain, out)

def save_ready(c, out):
    c = np.clip(c, 0, None); c = np.where(c > 0.72, 0.72 + 0.28 * (1 - np.exp(-(c - 0.72) / 0.28)), c)   # gentle shoulder
    s = np.where(c < 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-6), 1 / 2.4) - 0.055)
    return Image.fromarray((np.clip(s, 0, 1) * 255 + 0.5).astype('u1')).resize(out, Image.LANCZOS)

def rgb(hexa):
    """#hex -> linear colour"""
    v = np.array([int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)]); return np.where(v < 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4).astype('f4')

def mix(a, b, t): t = t[..., None] if np.ndim(t) == 2 else t; return a * (1 - t) + b * t
def step(a, lo, hi): t = np.clip((a - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)
