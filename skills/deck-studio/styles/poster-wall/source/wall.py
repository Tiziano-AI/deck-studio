"""wall.jpg: sunlit limewashed plaster, kept calm on purpose. What tells you bills have hung here is what they leave behind:
straight-edged pale rectangles of old paste, and the corners of paper nobody could scrape off. Run: python3 wall.py"""
from light import *
W, H, S = 1920, 1080, 1.4; w, h = int(W * S), int(H * S); sh = (h, w); yy, xx = np.mgrid[0:h, 0:w].astype('f4') / S
# plaster: trowel swells, sand, a few chips
smooth = lambda size, seed, st=(1, 1): gaussian_filter(fbm(sh, size * S, seed, 2.0, st), size * S * 0.09)
trowel = smooth(330, 1, (0.7, 1.6)); mid = smooth(110, 3, (0.8, 1.3)); sand = gaussian_filter(fbm(sh, 5 * S, 2, 0.6), 0.8)
z = trowel * 2.6 + mid * 0.55 + sand * 0.085
c = mix(rgb('#d67a35'), rgb('#e39a58'), step(fbm(sh, 340 * S, 4, 0.55), -1.1, 1.5)); c = mix(c, rgb('#c4662c'), step(fbm(sh, 200 * S, 5, 0.7, (2.2, 0.8)), 0.6, 2.6) * 0.5)
c = mix(c, rgb('#efb67c'), step(fbm(sh, 90 * S, 6, 0.35, (0.8, 2.0)), 0.7, 2.6) * 0.45)            # wash laid on with a wide brush
rain = step(fbm(sh, 120 * S, 7, 0.4, (3.2, 0.12)), 0.9, 2.8) * (1 - step(yy, 200, 1000)); c = mix(c, rgb('#8d4a24'), rain * 0.35)
chip = step(fbm(sh, 34 * S, 10, 0.9), 2.6, 2.66) * step(fbm(sh, 300 * S, 12, 1.0), 0.2, 0.9)
c = mix(c, mix(rgb('#cdb592'), rgb('#a88d6c'), step(sand, -1, 1.5)), chip); z -= gaussian_filter(chip, 0.9) * 2.6
# ghosts of old bills: x y w h turn, and which corners kept their paper
for k, (gx, gy, gw, gh, a, keep) in enumerate([(120, 90, 470, 660, -1.1, 'ab'), (700, 470, 600, 430, 0.7, 'd'), (1400, 130, 410, 580, 1.3, 'bd')]):
    ca, sa = np.cos(np.radians(a)), np.sin(np.radians(a)); u = (xx - gx - gw / 2) * ca + (yy - gy - gh / 2) * sa; v = -(xx - gx - gw / 2) * sa + (yy - gy - gh / 2) * ca
    ed = np.minimum(gw / 2 - np.abs(u), gh / 2 - np.abs(v)); ins = step(ed, -1.0, 1.5)
    paste = step(fbm(sh, 50 * S, 20 + k, 0.35, (1.9, 0.34)), -0.4, 2.4); rim = np.exp(-(ed / 9) ** 2) * ins
    c = mix(c, rgb('#f3c793'), ins * (0.18 + 0.24 * paste + 0.18 * rim)); z += ins * (0.35 + paste * 0.12)
    n1 = fbm(sh, 90 * S, 40 + k, 1.5); n2 = fbm(sh, 14 * S, 50 + k, 1.2)
    for q, (sx, sy) in zip('abcd', ((-1, -1), (1, -1), (-1, 1), (1, 1))):
        if q not in keep: continue
        du, dv = gw / 2 - u * sx, gh / 2 - v * sy; d = du * 0.9 + dv * 0.9 + n1 * 26 + n2 * 1.6; R = 92 + 30 * ((k * 7 + ord(q)) % 3)
        bit = step(R - d, 0, 1.5) * ins; face = step(R - 10 - 7 * n2 - d - n1 * 6, 0, 2.0) * ins
        stock = [('#e9e4d6', '#b9cbd0'), ('#e6e0cf', '#e9e4d6'), ('#dccf9f', '#e9e4d6'), ('#d9b3aa', '#d9b3aa')][k]
        c = mix(c, rgb('#f6f2ea'), bit); c = mix(c, rgb(stock[0]) * (1 + 0.05 * mid[..., None]), face); z += bit * 2.0 + face * 0.7 + bit * step(R - d, 22, 0) * 2.2
im = picture(c, z, S, gain=1.06); im.save('../images/wall.jpg', quality=72, optimize=True, progressive=True)
