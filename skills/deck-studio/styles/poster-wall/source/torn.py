"""torn.jpg: five bills on one spot, torn back one after another until the plaster shows. Newest at the left, oldest at the right.
Each LAYERS line is: where its tear crosses the middle of the slide (x), paper colour, seed. Add, drop or move lines freely;
a tear is one long edge from top to bottom, so it can never turn into islands on a map. Run: python3 torn.py"""
from light import *
from scipy.ndimage import distance_transform_edt
LAYERS = [(1690, '#d8cba6', 60), (1458, '#e0735a', 102), (1222, '#a9cf9f', 87), (985, '#8fbddb', 86), (745, '#fbfaf5', 34)]   # oldest first
W, H, S = 1920, 1080, 1.4; w, h = int(W * S), int(H * S); sh = (h, w); yy, xx = np.mgrid[0:h, 0:w].astype('f4') / S; Y = np.arange(h) / S
def tear(x0, seed):
    """one tear: its edge (x for every row), the width of bare white fibre along it, how far its lip stands off the wall"""
    L = lambda size, k, rough: line(h, size * S, seed + k, rough).astype('f4')
    edge = x0 - 0.17 * (Y - 540) + 32 * L(520, 1, 1.6) + 17 * (np.abs(L(150, 0, 1.1)) - 0.8) * np.tanh(2 * L(700, 2, 1.6)) + 2.6 * L(26, 3, 0.7)
    core = 7 + 34 * step(L(170, 4, 1.2), -0.2, 2.0) + 3.5 * np.abs(L(16, 5, 0.6))
    return edge, core, 24 * step(L(260, 6, 2.2), 0.0, 1.8)
# where words fit: for each strip, the clear left and right edge between two heights, in slide pixels
tears = [tear(x, seed) for x, _, seed in LAYERS[::-1]]
for k in range(len(tears)):
    print(LAYERS[::-1][k][1], *(f'y {a}-{a + 200}: {int(max((tears[k-1][0] + tears[k-1][2])[int(a*S):int((a+200)*S)].max(), 0)) if k else 0}-{int((tears[k][0] - tears[k][1])[int(a*S):int((a+200)*S)].min())}' for a in (80, 230, 380, 530, 680, 830)), sep='   ')
sand = gaussian_filter(fbm(sh, 5 * S, 2, 0.6), 0.8); cloud = fbm(sh, 300 * S, 4, 0.55)
c = mix(rgb('#d67a35'), rgb('#e39a58'), step(cloud, -1.1, 1.5)); c = mix(c, rgb('#f3c793'), 0.45 * step(fbm(sh, 60 * S, 21, 0.35, (1.9, 0.34)), -0.4, 2.4))
z = fbm(sh, 300 * S, 1, 2.0) * 2 + sand * 0.12
for k, (x0, stock, seed) in enumerate(LAYERS):
    edge, core, lift = tear(x0, seed); d = edge[:, None] - xx                             # d = distance inside the sheet
    on = step(d, -0.5, 0.9); face = step(d - core[:, None], -0.6, 1.0); inside = distance_transform_edt(d[::2, ::2] > 0).repeat(2, 0).repeat(2, 1)[:h, :w].astype('f4') * 2 / S
    tilt = np.radians([1.3, -1.8, 0.9, -1.1, 0.0][k % 5]); v = yy * np.cos(tilt) + xx * np.sin(tilt)      # what is left of its printing: rules, no words
    old = 1 - k / (len(LAYERS) - 1); paper = rgb(stock) * (1 + 0.045 * fbm(sh, 160 * S, seed + 7, 0.8)[..., None] * (0.4 + old))
    if k < len(LAYERS) - 1:
        rules = sum(step(half - np.abs(v - y), 0, 0.8) for y, half in ((64, 9), (84, 2), (1004, 2), (1024, 9)))
        paper = mix(paper, paper * 0.36, np.clip(rules, 0, 1) * 0.8)
        paper = mix(paper, rgb('#efe6d2'), 0.35 * old * step(fbm(sh, 130 * S, seed + 8, 0.5, (2.2, 0.6)), 0.3, 2.2))
    c = mix(c, rgb('#fdfbf4') * (0.93 + 0.05 * sand[..., None]), on); c = mix(c, paper, face)
    crease = np.zeros(sh, 'f4'); r = np.random.default_rng(seed)
    for _ in range(9):                                                                                     # pulled towards the tear when it came off
        a = r.normal(0.25, 0.35); cy = r.uniform(0, H); len_ = r.uniform(120, 300); cx = x0 - r.uniform(20, 420); u = (xx - cx) * np.cos(a) + (yy - cy) * np.sin(a); q = -(xx - cx) * np.sin(a) + (yy - cy) * np.cos(a)
        crease += 0.5 * np.exp(-(q / 3.4) ** 2) * np.clip(1 - (u / len_) ** 2, 0, 1)
    z = z * (1 - 0.12 * on) + on * 1.4 + face * 0.9 + on * (crease + gaussian_filter(fbm(sh, 110 * S, seed + 9, 2.0), 9 * S) * 0.7)
    z += on * gaussian_filter(np.where(d > -40, lift[:, None], 0) * np.exp(-inside / 34), 2.2 * S)     # lips that stand off the wall
im = picture(c, z, S, gain=1.06); im.save('../images/torn.jpg', quality=78, optimize=True, progressive=True)
