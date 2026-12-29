"""wrinkles.webp: what a paste brush leaves in a sheet, as clear black and clear white, so it works on any paper colour and over ink. Run: python3 wrinkles.py"""
from light import *
W, H, S = 1920, 1080, 1.5; w, h = int(W * S), int(H * S); r = np.random.default_rng(11)
yy, xx = np.mgrid[0:h, 0:w].astype('f4') / S
z = np.zeros((h, w), 'f4')
for i in range(74):                                   # creases: long, mostly downhill of the brush, tapering at both ends
    a = r.normal(np.pi / 2 + 0.12, 0.42); L = r.uniform(60, 330) if i % 3 else r.uniform(25, 80); cx, cy = r.uniform(0, W), r.uniform(0, H)
    wd = r.uniform(2.2, 5.0); am = r.uniform(0.16, 0.42) * wd / 3.2; bend = r.normal(0, 0.00032); m = L + 30
    x0, x1, y0, y1 = [int(np.clip(v * S, 0, lim)) for v, lim in ((cx - m, w), (cx + m, w), (cy - m, h), (cy + m, h))]
    u, v = xx[y0:y1, x0:x1] - cx, yy[y0:y1, x0:x1] - cy
    al = u * np.cos(a) + v * np.sin(a); ac = -u * np.sin(a) + v * np.cos(a) - bend * al**2
    z[y0:y1, x0:x1] += am * np.exp(-(ac / wd) ** 2 * (1 + 0.6 * np.sign(ac))) * np.clip(1 - (al / L) ** 2, 0, 1)
soft = lambda size, seed, k: gaussian_filter(fbm((h, w), size * S, seed, 2.2), size * S * k)
z += soft(300, 3, 0.10) * 2.6 + soft(80, 4, 0.10) * 0.24          # the wall felt through the paper
z += gaussian_filter(np.maximum(soft(130, 9, 0.05) - 1.3, 0), 6 * S) * 1.4    # a few blisters
sun, sky = light(z, S, reach=20)
v = (0.80 * sun + 0.20 * sky) / np.median(0.80 * sun + 0.20 * sky)
dark = np.clip(1 - v, 0, 1) ** 0.95 * 0.95; lite = np.clip(v - 1, 0, 1) * 1.25
o = np.zeros((h, w, 4), 'f4'); o[..., :3] = np.where((v > 1)[..., None], 255, np.array([38, 40, 62])); o[..., 3] = np.round(np.clip(gaussian_filter(np.where(v > 1, lite, dark), 0.7) - 0.016, 0, 0.6) * 85) * 3
Image.fromarray(o.astype('u1'), 'RGBA').resize((1440, 810), Image.LANCZOS).save('../images/wrinkles.webp', quality=40, alpha_quality=100, method=6)
