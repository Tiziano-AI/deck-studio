"""The snow surface in low sun, as one repeating tile: white, with its small shadows blue. Same method as faces.py.
  uv run --with numpy --with scipy --with pillow python field.py      writes ../images/field.jpg"""
import os; from faces import *
warpx = 40*cloud(500, 260, 3)
ridge = warp(cloud(360, 62, 2.6), warpx, .35*warpx)*9 + cloud(700, 300, 3)*16 + cloud(90, 22, 2.4)*2.2      # wind-laid ripples, long across the slope
h = ridge + .34*cloud(5, 4, 2) + .55*cloud(16, 10, 2.4)
gx = (np.roll(h, -1, 1)-np.roll(h, 1, 1))/2; gy = (np.roll(h, -1, 0)-np.roll(h, 1, 0))/2
n = np.sqrt(1+gx**2+gy**2); s = np.array([-.42, -.74, .53]); lit = (-gx*s[0]-gy*s[1]+s[2])/n                    # sun beyond the top left
lit = .80 + .34*(lit-s[2]); lit += .02*grain
spark = nd.gaussian_filter((rng.random((H, W)) > .9992)*1.0, .6, mode='wrap')
stops = np.array([.30, .55, .74, .88, 1.0]); ramp = np.array([[96, 150, 212], [158, 198, 236], [212, 231, 248], [240, 247, 253], [255, 254, 250]], float)
rgb = np.stack([np.interp((lit+spark).clip(0, 1), stops, ramp[:, c]) for c in range(3)], -1)
if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../images/field.jpg')
    Image.fromarray(rgb.round().astype('uint8')).save(out, quality=72, optimize=True, subsampling=2); print(os.path.getsize(out)//1024, 'KB')
