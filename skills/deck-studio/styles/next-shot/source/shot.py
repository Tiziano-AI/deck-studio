#!/usr/bin/env python3
"""Work out a snooker shot from ball positions and print it as HTML for the deck.

    python3 shot.py shots.json            check every shot and say what happens
    python3 shot.py shots.json easy       print the pictures for one shot
    python3 shot.py shots.json ../deck.html   put every shot between its <!-- shot:name --> and <!-- /shot --> marks

Positions are millimetres on a full-size table: x from the left cushion, y down from the top
cushion. At scale 1 a millimetre is a pixel. No packages, no 3D program. The rules it applies:

  1. The white is at the ghost ball when it strikes: one ball's width behind the object ball,
     on the line from the pocket through that ball.
  2. Struck with stun, the white leaves at a right angle to the line the object ball takes.
  3. A ball turns when its edge meets the cushion, so its centre turns half a ball earlier;
     it leaves at the angle it came in.
  4. A ball passes another only if their centres stay a full ball's width apart.
  5. A ball goes into a pocket only if it passes between the cushion ends without touching.
"""
import json, math, re, sys

BALL, WIDTH, LENGTH = 52.5, 1778.0, 3569.0
R = BALL / 2
# A corner pocket is the gap between two cushion ends, each a curve of 70 mm radius. Aim through the middle of it.
CURVE, END, AIM = 70.0, 95.0, 12.5
CORNER = {"top-left": (0, 0, 1, 1), "top-right": (WIDTH, 0, -1, 1), "bottom-left": (0, LENGTH, 1, -1), "bottom-right": (WIDTH, LENGTH, -1, -1)}
POCKET = {n: (x + sx * AIM, y + sy * AIM) for n, (x, y, sx, sy) in CORNER.items()} | {"middle-left": (-10, LENGTH / 2), "middle-right": (WIDTH + 10, LENGTH / 2)}
SLOWING, CUSHION = 98.0, 0.8     # mm/s² of rolling friction; speed kept at a cushion

def sub(a, b): return (a[0] - b[0], a[1] - b[1])
def dot(a, b): return a[0] * b[0] + a[1] * b[1]
def along(p, d, s): return (p[0] + d[0] * s, p[1] + d[1] * s)
def dist(a, b): return math.dist(a, b)
def unit(v): n = math.hypot(*v); return (v[0] / n, v[1] / n)
def stop(message): sys.exit("This shot can't be played: " + message)

def gap(p, a, b):
    """Distance from point p to the segment a-b."""
    d = sub(b, a); t = max(0, min(1, dot(sub(p, a), d) / dot(d, d)))
    return dist(p, along(a, d, t))

def clear(path, balls, leave_out, who):
    for a, b in zip(path, path[1:]):
        for name, (_, x, y) in balls.items():
            if name not in leave_out and gap((x, y), a, b) < BALL:
                stop(f"{who} runs into {name}, {gap((x, y), a, b):.0f} mm between centres on the way")

def room(ball, into):
    """Millimetres to spare between the cushion ends for a ball on the line to this pocket."""
    d = unit(sub(POCKET[into], ball))
    if into not in CORNER: return 25 if abs(d[0]) > 0.6 else -1       # a middle pocket takes no thin angles
    x, y, sx, sy = CORNER[into]; ends = (x + sx * END, y - sy * CURVE), (x - sx * CURVE, y + sy * END)
    return min(abs(d[0] * (e[1] - ball[1]) - d[1] * (e[0] - ball[0])) for e in ends) - CURVE - R

def to_cushion(p, d):
    """Distance the centre travels before the edge touches a cushion, and which way it turns."""
    hits = []
    if d[0]: hits.append((((WIDTH - R if d[0] > 0 else R) - p[0]) / d[0], 0))
    if d[1]: hits.append((((LENGTH - R if d[1] > 0 else R) - p[1]) / d[1], 1))
    return min(h for h in hits if h[0] > 1e-6)

def next_shot(white, balls, then, gone):
    """Can the white see the ball it wants, all of it, and at what angle is the pot?"""
    ball = balls[then["want"]][1:]; hole = POCKET[then["into"]]
    ghost = along(ball, unit(sub(ball, hole)), BALL)
    far = dist(white, ball); half = math.asin(BALL / far); mid = math.atan2(*sub(ball, white)[::-1])
    seen, n = 0, 2001                                   # try every line that would touch the ball
    for i in range(n):
        a = mid + half * (2 * i / (n - 1) - 1); d = (math.cos(a), math.sin(a))
        end = along(white, d, far * math.cos(a - mid) - math.sqrt(max(0, BALL**2 - (far * math.sin(a - mid))**2)))
        seen += all(gap(b[1:], white, end) >= BALL for k, b in balls.items() if k not in gone | {then["want"]})
    cos = dot(unit(sub(ghost, white)), unit(sub(hole, ball)))
    lane = min((gap(b[1:], ball, hole) for k, b in balls.items() if k not in gone | {then["want"]}), default=9e9)
    return {"seen": seen / n, "angle": math.degrees(math.acos(min(1, cos))), "lane": lane}

def play(table, name):
    shot, balls = table["shots"][name], table["balls"]
    start, target, hole = balls["us"][1:], balls[shot["hit"]][1:], POCKET[shot["into"]]
    line = unit(sub(hole, target)); ghost = along(target, line, -BALL)          # rule 1
    aim = unit(sub(ghost, start)); full = dot(aim, line)
    if full < 0.26: stop("the cut is thinner than 75 degrees")
    if room(target, shot["into"]) < 3: stop(f"{shot['hit']} catches the edge of the pocket")
    clear([start, ghost], balls, {"us", shot["hit"]}, "the white")
    clear([target, hole], balls, {"us", shot["hit"]}, "the object ball")
    side = sub(aim, (line[0] * full, line[1] * full)); thin = math.hypot(*side); d = unit(side)  # rule 2
    path, p = [ghost], ghost
    then = shot["then"]; left = shot["run"]
    if left == "straight":                              # roll until the next pot is dead straight
        b = balls[then["want"]][1:]; n = unit(sub(b, POCKET[then["into"]]))
    while True:
        s, axis = to_cushion(p, d)                      # rule 3
        if left == "straight":
            across = lambda q: (q[0] - b[0]) * n[1] - (q[1] - b[1]) * n[0]
            slope = d[0] * n[1] - d[1] * n[0]; t = -across(p) / slope if slope else -1
            if 0 < t <= s and dot(sub(along(p, d, t), b), n) > BALL: path.append(along(p, d, t)); break
            if len(path) > 4: stop("the white never gets straight on the next ball")
        elif left <= s: path.append(along(p, d, left)); break
        else: left -= s
        p = along(p, d, s); path.append(p); d = (-d[0], d[1]) if axis == 0 else (d[0], -d[1])
    clear(path, balls, {"us", shot["hit"]}, "the white, after the pot,")           # rule 4
    return {"start": start, "ghost": ghost, "cut": math.degrees(math.acos(full)), "path": path,
            "target": target, "hole": hole, "thin": thin, "full": full, "rest": path[-1],
            "room": room(target, shot["into"]), "next": next_shot(path[-1], balls, then, {"us", shot["hit"]})}

def flashes(r, about=18):
    """Where the balls are at equal intervals from the moment the white is struck until it stops.
    Speeds are worked back from the stop, so the pictures crowd together as the ball slows.
    The number of pictures is the one near `about` that catches the white as it strikes."""
    legs = [(r["start"], r["ghost"])] + list(zip(r["path"], r["path"][1:])); v = 0; runs = []
    for i, (a, b) in reversed(list(enumerate(legs))):
        v0 = math.sqrt(v * v + 2 * SLOWING * dist(a, b)); runs.insert(0, (a, b, v0, (v0 - v) / SLOWING))
        v = v0 / (r["thin"] if i == 1 else CUSHION)
    total, struck = sum(t for *_, t in runs), runs[0][3]
    n = min(range(about - 3, about + 4), key=lambda n: abs(struck / total * n - round(struck / total * n)))
    def where(t):
        for a, b, v0, T in runs:
            if t <= T: return along(a, unit(sub(b, a)), v0 * t - SLOWING * t * t / 2)
            t -= T
        return r["rest"]
    whites = [where(total * i / n) for i in range(n)]; reds = []; v0 = runs[1][2] / r["thin"] * r["full"]
    for i in range(1, n):
        t = total * i / n - struck; s = v0 * t - SLOWING * t * t / 2
        if s > dist(r["target"], r["hole"]) + BALL: break                       # it has dropped
        if s > R: reds.append(along(r["target"], unit(sub(r["hole"], r["target"])), s))
    return [w for w in whites if dist(w, r["rest"]) > R], reds

def html(table, name):
    r = play(table, name); v = table["view"]; k = v["scale"]; shot = table["shots"][name]; w = 120 * k
    def ball(colour, p, seen=1):                        # the picture is 120 mm square with the ball in the middle
        fade = "" if seen == 1 else f";opacity:{seen:.2f}"
        return f'<img class="ball" src="images/ball-{colour}.png" alt="" style="left:{v["x"] + p[0]*k - w/2:.1f}px;top:{v["y"] + p[1]*k - w/2:.1f}px;width:{w:g}px{fade}">'
    def trail(colour, points, lo, hi): return [ball(colour, p, lo + (hi - lo) * i / max(1, len(points) - 1)) for i, p in enumerate(points)]
    at = lambda p: f'{v["x"] + p[0]*k:.1f} {v["y"] + p[1]*k:.1f}'
    want, hole, eye = table["balls"][shot["then"]["want"]][1:], POCKET[shot["then"]["into"]], r["rest"]
    look = unit(sub(want, eye)); wall = [dot(sub(b[1:], eye), look) for n, b in table["balls"].items()
        if n not in ("us", shot["hit"], shot["then"]["want"]) and gap(b[1:], eye, want) < BALL]
    line = [along(eye, look, R), along(eye, look, min(wall) - R)] if wall else [along(eye, look, R), want, along(hole, unit(sub(want, hole)), 50)]
    sight = f'<svg viewBox="0 0 1920 1080" aria-hidden="true"><path class="sight" d="M{" L".join(map(at, line))}"/></svg>'
    whites, reds = flashes(r, shot.get("flashes", 18)); hit = table["balls"][shot["hit"]][0]
    still = [ball(c, (x, y)) for n, (c, x, y) in table["balls"].items() if n != "us"]
    return "\n".join([sight] + trail("white", whites, .30, .62) + trail(hit, reds, .75, .75) + still + [ball("white", r["rest"])])

if __name__ == "__main__":
    table = json.load(open(sys.argv[1]))
    if len(sys.argv) > 2 and sys.argv[2].endswith(".html"):
        page = open(sys.argv[2], encoding="utf-8").read()
        for name in table["shots"]:
            page, n = re.subn(rf"(<!-- shot:{name} -->).*?(<!-- /shot -->)", lambda m: m[1] + "\n" + html(table, name) + "\n" + m[2], page, flags=re.S)
            print(name, "written" if n else "has no place in this page")
        open(sys.argv[2], "w", encoding="utf-8").write(page); sys.exit()
    if len(sys.argv) > 2: print(html(table, sys.argv[2])); sys.exit()
    for name in table["shots"]:
        r = play(table, name); f = lambda p: f"({p[0]:.0f}, {p[1]:.0f})"
        print(f'{name}: cut {r["cut"]:.0f}°, {r["room"]:.0f} mm to spare each side at the pocket, strikes at {f(r["ghost"])}, then {" > ".join(map(f, r["path"][1:]))}')
        print(f'   next ball: {r["next"]["seen"]:.0%} of it can be hit, pot is {r["next"]["angle"]:.1f}° off straight, nearest ball to its line {r["next"]["lane"]:.0f} mm')
