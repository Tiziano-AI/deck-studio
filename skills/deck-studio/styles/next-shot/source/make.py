"""blender -b --factory-startup --python-exit-code 1 -P make.py -- <picture> <out.png> [scale] [samples]"""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from table import *
import shot
what, out = argv[0], argv[1]; k = float(argv[2]) if len(argv) > 2 else 1; n = int(argv[3]) if len(argv) > 3 else 96
V = SHOTS["view"]; mid = ((960 - V["x"]) / V["scale"], (540 - V["y"]) / V["scale"]); wide = 1920 / V["scale"]

if what == "table":                                         # the top end from above, no balls
    scene(int(1920 * k), int(1080 * k), n); table(cloth()); key(2.1); lamp(mid[0] - 40, mid[1] - 30, 10, 13, 5, 1500); above(*mid, wide)
    render(out)
elif what == "balls":                                       # every ball, 120 mm square, its shadow in the alpha
    import numpy as np                                      # out is a folder; one run renders the bare cloth once
    s = scene(480, 480, n); bed = mesh("bed", [P(-900, 900), P(900, 900), P(900, -900), P(-900, -900)], [(0, 1, 2, 3)], cloth())
    lamp(-430, -400, 8.5, 8.6, 3.2, 1500); lamp(0, 0, 14, 16, 16, 300).visible_glossy = False; above(0, 0, 120)
    def shot():
        t = os.path.join(out, "tmp.png"); render(t); i = bpy.data.images.load(t); a = np.array(i.pixels[:]).reshape(480, 480, 4)[..., :3]
        bpy.data.images.remove(i); os.remove(t); return a
    empty = shot(); y, x = np.mgrid[0:480, 0:480]; d = np.hypot(x + .5 - 240, y + .5 - 240)
    disc = np.clip(105.5 - d, 0, 1); fade = np.clip((235 - d) / 60, 0, 1)      # the ball is 210 px across
    f = 108.5 / np.maximum(d, 1); ny, nx = (np.clip(np.round(239.5 + (v - 239.5) * f).astype(int), 0, 479) for v in (y, x))
    for colour in (sys.argv[-1].split(",") if "," in sys.argv[-1] else BALLS):
        b = ball(colour, 0, 0); lit = shot(); bpy.data.objects.remove(b)
        dark = np.clip(1.01 - lit.mean(2) / empty.mean(2) - 0.02, 0, 1) * fade; dark = np.where(d < 108, dark[ny, nx], dark)
        a = disc + (1 - disc) * dark; rgb = np.where(a[..., None] > 1e-4, lit * disc[..., None] / np.maximum(a, 1e-4)[..., None], 0)
        im = bpy.data.images.new("o", 480, 480, alpha=True); im.pixels = np.dstack([rgb, a]).astype("f").ravel()
        im.filepath_raw = os.path.join(out, f"ball-{colour}.png"); im.file_format = "PNG"; im.save()
else:                                                       # the pictures at eye level, 16:9
    s = scene(int(1920 * k), int(1080 * k), n)
    def lay(*names, white=None):
        for name in names: c, x, y = SHOTS["balls"][name]; ball(c, x, y)
        if white: ball("white", *white)
    rest = {name: shot.play(SHOTS, name)["rest"] for name in SHOTS["shots"]}; black = SHOTS["balls"]["county"][1:]
    def from_white(name, back, up, side=0):                 # an eye behind the white, on its line to the black
        ux, uy = shot.unit(shot.sub(black, rest[name])); return P(rest[name][0] - ux * back - uy * side, rest[name][1] - uy * back + ux * side, up)
    if what == "hidden":                                    # where the white stops after the easy shot
        table(cloth(True)); lay("supplier", "county"); lamp(700, 420, 9, 22, 6, 2300)
        look(from_white("easy", 118, 0.86, 9), from_white("easy", -260, 0.30), 46, focus=from_white("easy", -180, 0.4), fstop=8, shift=(-0.17, 0.02))
    elif what == "open":                                    # behind the white: white, black and pocket in one line
        table(cloth(True)); lay("supplier", "county", "orrowby", white=rest["hard"]); lamp(900, 420, 9, 22, 6, 2600)
        look(from_white("hard", 391, 1.5), P(black[0], black[1], -0.62), 52, focus=from_white("hard", -400, 0.3), fstop=22, shift=(-0.19, 0.0))
    elif what == "white":                                   # the opening: one ball, very close, the black far off
        mesh("bed", [P(-3000, 3000), P(6000, 3000), P(6000, -4000), P(-3000, -4000)], [(0, 1, 2, 3)], cloth(True))
        ball("white", 0, 0); ball("black", -8, -640); lamp(-90, -160, 7.5, 7, 2.6, 1050); lamp(-700, 900, 5, 9, 9, 1000).visible_glossy = False
        b = lamp(-200, -2600, 4.5, 34, 1.6, 900); b.rotation_euler = (math.radians(-80), 0, 0)
        look(P(-52, 176, 0.42), P(-52, 0, 0.36), 50, focus=P(0, 24, 0.3), fstop=8)
    elif what == "cloth":                                   # bare cloth from above under the lamp
        mesh("bed", [P(-900, 1900), P(2900, 1900), P(2900, -900), P(-900, -900)], [(0, 1, 2, 3)], cloth()); key(2.1); lamp(980, 560, 10, 13, 5, 1500); above(960, 540, 1920)
    elif what == "chalk":                                   # the top of a chalk cube, 1 unit = 1 mm here
        import numpy as np
        M, N = 1700, 960; X, Y = np.meshgrid(np.linspace(-7, 16, M), np.linspace(-6.5, 6.5, N))
        def lumps(n, seed):                                 # smooth random waves, for a worn edge and faint scuffs
            q = np.random.default_rng(seed); return sum(np.sin(X * a + Y * b + p) for a, b, p in zip(*(q.normal(0, n, 14), q.normal(0, n, 14), q.uniform(0, 6.3, 14)))) / 7
        cx, cy = 10.4, -0.2; d = np.hypot(X - cx, (Y - cy) * 1.05) + 0.10 * lumps(1.1, 1) + 0.05 * lumps(5, 2)
        t = np.clip(1 - (d / 4.75) ** 2, 0, None); z = -1.5 * t ** 0.62 - 0.10 * np.exp(-((d - 4.85) / 0.35) ** 2)       # the hollow a 10 mm cue tip wears
        z += np.where(d < 4.65, 0.006 * np.sin(d * 13 + 3.0 * lumps(0.5, 3)) * np.clip(lumps(0.45, 4), 0, 1), 0)
        v = np.stack([X, Y, z], -1).reshape(-1, 3); q = np.arange(N * M).reshape(N, M); f = np.stack([q[:-1, :-1], q[:-1, 1:], q[1:, 1:], q[1:, :-1]], -1).reshape(-1, 4)
        c = Mat("chalk"); at = c.node("NewGeometry").outputs["Position"]; grain = c.noise(at, 11, 10, 0.85); soft = c.noise(at, 0.35, 4)
        c.surface(Base_Color=c.ramp(c.math("ADD", c.math("MULTIPLY", grain, 0.5), c.math("MULTIPLY", soft, 0.5)), [(0.3, (0.15, 0.42, 0.62)), (0.7, (0.24, 0.54, 0.74))]), Roughness=1.0, Specular_IOR_Level=0.0,
                  Normal=c.node("Bump", {"Height": grain, "Strength": 0.55, "Distance": 0.10}).outputs[0])
        o = mesh("chalk", v.tolist(), f.tolist(), c.m); o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons)); key(4.0)
        cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = 22; co = bpy.data.objects.new("c", cam); bpy.context.collection.objects.link(co); co.location = (4.5, 0, 40); s.camera = co
    render(out)
