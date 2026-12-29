"""Snow seen against the light, as repeating tiles. No Blender: numpy, scipy and Pillow.
  uv run --with numpy --with scipy --with pillow python faces.py      writes ../images/face.jpg
Everything is made from noise that wraps round, so the tile repeats in both directions."""
import sys, os
import numpy as np
from scipy import ndimage as nd
from PIL import Image
W, H = 1280, 800
rng = np.random.default_rng(11)
fy, fx = np.meshgrid(np.fft.fftfreq(H)*H, np.fft.rfftfreq(W)*W, indexing='ij')

def cloud(lx, ly, slope=1.6):
    """Wrapping noise whose features are about lx by ly px; larger slope = smoother. Mean 0, deviation 1."""
    r = np.sqrt((fx*lx/W)**2 + (fy*ly/H)**2)
    a = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((H, W)))/(1+r**2)**(slope*.75), s=(H, W))
    a -= a.mean(); return a/a.std()

def warp(a, dx, dy):
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    return nd.map_coordinates(a, [yy+dy, xx+dx], order=1, mode='wrap')

swell = 6*cloud(700, 500, 3)
lam = warp(.70*cloud(420, 30, 2.4) + .40*cloud(300, 11, 2.2) + .16*cloud(160, 4, 1.8), 0*swell, swell)      # what each snowfall left
# the shovel shaves the wall in upright strips, each a little off the last
x = np.arange(W)[None, :] + 26*cloud(300, 900, 3) + np.arange(H)[:, None]*0.0
cuts = np.sort(rng.uniform(0, W, 7)); d = (x[..., None]-cuts) % W; near = d.min(-1); strip = d.argmin(-1)
tilt = rng.uniform(-1, 1, 7)[strip]; facet = tilt*(near/180-.5).clip(-.6, .6) + .55*np.exp(-near/5)
grain = cloud(3.0, 2.8, 1.8); salt = cloud(9, 8, 2.2)
lumps = cloud(54, 40, 2.2)
light = .49 + .034*lam + .070*facet + .042*grain + .046*salt + .030*lumps
relief = cloud(7, 6, 2.6) + .8*cloud(22, 16, 2.6); light += .050*(np.roll(relief, 2, 0)-np.roll(relief, -2, 0)).clip(-1.6, 2.4)
# single coarse crystals that catch the light, and small pits that do not
g = nd.gaussian_filter((rng.random((H, W)) > .9985)*rng.uniform(.3, 1, (H, W)), .75, mode='wrap'); light += 1.5*g
g = nd.gaussian_filter((rng.random((H, W)) > .9975)*1.0, 1.1, mode='wrap'); light -= .55*g
stops = np.array([0, .22, .45, .68, .88, 1.0])
ramp = np.array([[7, 27, 62], [15, 58, 120], [40, 112, 188], [112, 176, 232], [208, 233, 251], [252, 254, 255]], float)
rgb = np.stack([np.interp(light.clip(0, 1), stops, ramp[:, c]) for c in range(3)], -1)
if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../images/face.jpg')
    Image.fromarray(rgb.round().astype('uint8')).save(out, quality=72, optimize=True, subsampling=2); print(os.path.getsize(out)//1024, 'KB')
