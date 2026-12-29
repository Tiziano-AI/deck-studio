"""The skin of closed-cell foam: thousands of small bubbles, cut through and lit from the upper left.
Writes ../images/cells.webp, a square tile that repeats without a joint. Everything in it wraps round, and it is
saved with a rim of 4 px taken from its other side, so that enlarging and compressing can't leave a line either.
The page lays the 428 px picture at -4, -4 in a tile of 420.
    uv run --with numpy --with scipy --with pillow python3 cells.py"""
import pathlib
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree

N, S = 420, 3                    # tile in px; drawn S times larger, then reduced
CELL = 5.25                      # width of a bubble in px
r = np.random.default_rng(11)
n = N * S

# bubble centres: a jittered grid, relaxed twice, so sizes vary but nothing clumps
k = round(N / CELL)
g = (np.stack(np.meshgrid(np.arange(k), np.arange(k)), -1).reshape(-1, 2) + .5 + r.uniform(-.5, .5, (k * k, 2))) / k * n
tree = cKDTree(g % n, boxsize=n)
yy, xx = np.mgrid[0:n, 0:n]
d, i = tree.query(np.stack([xx, yy], -1).reshape(-1, 2) + .5, k=2)
edge = ((d[:, 1] - d[:, 0]) / (S * CELL * .5)).reshape(n, n)       # 0 on the wall between two bubbles
deep = r.uniform(.25, 1, len(g))[i[:, 0]].reshape(n, n)            # some bubbles are cut open further than others
deep = np.where(r.random(len(g))[i[:, 0]].reshape(n, n) > .993, 1.5, deep)
h = -deep * np.clip(edge, 0, 1) ** .7
h = nd.gaussian_filter(h, S * .55, mode='wrap')

gy, gx = (np.roll(h, -1, 0) - np.roll(h, 1, 0)), (np.roll(h, -1, 1) - np.roll(h, 1, 1))
light = -(gx * .7 + gy)          # >0: the slope faces the lamp
light = light / light.std() * 11 + (h - h.mean()) / h.std() * 5
light = light.reshape(N, S, N, S).mean((1, 3))
light -= light.mean()

im = np.zeros((N, N, 4), 'uint8')
im[..., :3] = np.where(light[..., None] > 0, (255, 255, 255), (60, 24, 0))
im[..., 3] = np.clip(np.abs(light) * np.where(light > 0, 1.15, 1.05), 0, 84)
out = pathlib.Path(__file__).resolve().parent.parent / 'images/cells.webp'
Image.fromarray(np.pad(im, ((4, 4), (4, 4), (0, 0)), mode='wrap')).save(out, quality=80, alpha_quality=80, method=6)
print(out, out.stat().st_size)
# joint check: the step across each joint must lie among the steps between any two neighbouring rows or columns
for name, a in ('rows', light), ('columns', light.T):
    steps = np.abs(np.diff(a, axis=0)).mean(1)
    print(name, 'joint', np.abs(a[0] - a[-1]).mean().round(2), 'elsewhere', steps.min().round(2), 'to', steps.max().round(2))
