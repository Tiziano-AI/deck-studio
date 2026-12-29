"""A sawn face of snow in open shade, lit only by the blue sky: pale, smooth, with the saw's drift and a few torn-out grains. Same method as faces.py.
  uv run --with numpy --with scipy --with pillow python shade.py      writes ../images/shade.jpg"""
import os; from faces import *
saw = warp(.6*cloud(900, 13, 2.2) + .5*cloud(500, 5, 2), 0*swell, 2.5*swell)                       # long shallow scratches, a little off level
tooth = cloud(4, 3.4, 2.2); h2 = 1.0*tooth + .9*cloud(12, 9, 2.6) + 1.2*cloud(40, 26, 2.8)
rel = np.roll(h2, 2, 0)-np.roll(h2, -2, 0) + .5*(np.roll(h2, 2, 1)-np.roll(h2, -2, 1))
light = .50 + .040*saw + .055*rel.clip(-2, 2) + .085*cloud(420, 260, 3) + .022*grain
pits = nd.gaussian_filter((rng.random((H, W)) > .99965)*1.0, (1.3, 2.2), mode='wrap'); pits /= pits.max(); light += .34*np.roll(pits, 3, 0) - .42*pits
g = nd.gaussian_filter((rng.random((H, W)) > .9992)*rng.uniform(.3, 1, (H, W)), .6, mode='wrap'); light += 1.0*g
stops = np.array([0, .25, .5, .75, 1.0]); ramp = np.array([[74, 128, 190], [124, 174, 224], [160, 202, 240], [194, 224, 248], [250, 253, 255]], float)
rgb = np.stack([np.interp(light.clip(0, 1), stops, ramp[:, c]) for c in range(3)], -1)
if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../images/shade.jpg')
    Image.fromarray(rgb.round().astype('uint8')).save(out, quality=72, optimize=True, subsampling=2); print(os.path.getsize(out)//1024, 'KB')
