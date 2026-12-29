"""Flat glass: put any flat drawing behind reeded glass, as plain SVG paths. No 3D program, no picture, no filter.

A shape is (colour, [(x, y), ...]). reeded() cuts it into strips one PITCH wide; every strip shows a slice MAG times
as wide, mirrored, which is what a real reed does to something further away than its focal length.
MAG 1.6 looks like a cup 8 cm behind the glass, 6 like a face at the basin. rays() gives the true optics for a diagram."""
import math

def ellipse(cx, cy, rx, ry, a0=0, a1=360, n=90):
    return [(cx + rx*math.cos(math.radians(a0 + (a1-a0)*k/n)), cy + ry*math.sin(math.radians(a0 + (a1-a0)*k/n))) for k in range(n+1)]

def bezier(p, q, r, s, n=30):
    return [tuple((1-t)**3*a + 3*(1-t)**2*t*b + 3*(1-t)*t*t*c + t**3*d for a, b, c, d in zip(p, q, r, s)) for t in [k/n for k in range(n+1)]]

def clip(poly, x, keep_right):
    out = []
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
        a, b = (ax >= x, bx >= x) if keep_right else (ax <= x, bx <= x)
        if a: out.append((ax, ay))
        if a != b: out.append((x, ay + (by-ay)*(x-ax)/(bx-ax)))
    return out

def band(poly, y0, y1):
    """Cut a shape off at y0 and y1, for instance at the slide's edges."""
    turn = lambda p: [(y, x) for x, y in p]
    return turn(clip(clip(turn(poly), y0, True), y1, False))

def path(poly): return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in poly) + 'Z' if len(poly) > 2 else ''

def plain(shapes, x0=-1e4, x1=1e4):
    """The same shapes in front of the glass, cut off at x0 and x1."""
    return ''.join(f'<path fill="{c}" d="{d}"/>' for c, p in shapes if (d := path(clip(clip(p, x0, True), x1, False))))

def reeded(shapes, x0, x1, pitch, mag=1.6):
    """The shapes seen through reeds that run from x0 to x1."""
    out = []
    for colour, poly in shapes:
        d = ''
        for i in range(math.ceil((x1-x0)/pitch - 1e-6)):
            c = x0 + (i+.5)*pitch; half = pitch/2
            piece = clip(clip(poly, c - mag*half, True), c + mag*half, False)
            piece = [(min(x1, c - (x-c)/mag), y) for x, y in piece]
            d += path(piece)
        if d: out.append(f'<path fill="{colour}" d="{d}"/>')
    return ''.join(out)

def shine(x0, x1, pitch, height, ident):
    """The light on each reed. Draw it over reeded(); without it the slices look like torn paper. ident must be unique in the deck."""
    stops = ((0, '#fff', .55), (.16, '#fff', .1), (.8, '#10201f', 0), (1, '#10201f', .2))
    return (f'<defs><linearGradient id="{ident}">' + ''.join(f'<stop offset="{o}" stop-color="{c}" stop-opacity="{a}"/>' for o, c, a in stops) + '</linearGradient></defs>'
            + ''.join(f'<rect x="{x0+i*pitch:.1f}" y="0" width="{pitch}" height="{height}" fill="url(#{ident})"/>' for i in range(round((x1-x0)/pitch))))

def satin(shapes, smear, ident):
    """The shapes behind satin: a hard edge spreads over `smear` px. An SVG filter, so never put words inside."""
    return f'<defs><filter id="{ident}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="{smear/2.56:.1f}"/></filter></defs><g filter="url(#{ident})">{plain(shapes)}</g>'

def rays(pitch=20, depth=3.4, thick=4.6, index=1.5, n=9):
    """Snell's law through one reed, viewer far away. Returns (height at the back face, slope) for n parallel rays, in mm."""
    rad = (pitch**2/4 + depth**2)/(2*depth); out = []
    for k in range(n):
        h = (k/(n-1) - .5)*pitch; a = math.asin(h/rad); b = math.asin(math.sin(a)/index); bend = a - b
        run = thick + math.sqrt(rad*rad - h*h) - (rad - depth)
        out.append((h - run*math.tan(bend), -math.tan(math.asin(index*math.sin(bend)))))
    return out

if __name__ == '__main__':
    r = rays()
    for d in (100, 400, 1000): print(f'{d/10:.0f} cm behind Reed 20, one reed shows {abs(r[-1][0] + d*r[-1][1])*2/10:.1f} cm')
