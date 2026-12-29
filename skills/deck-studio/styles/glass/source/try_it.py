"""The same test without a 3D program. One picture area, several versions, cropped alike. Needs Python 3 and ImageMagick.

  python3 try_it.py photos X Y W H OUT a.jpg b.jpg c.jpg ...      your own photographs of real samples (fabric, paper, paint, lenses)
  python3 try_it.py jpeg   X Y W H OUT photo.jpg 80 20 8 3        one photograph, really compressed; prints each file's size
  python3 try_it.py filter X Y W H OUT photo.jpg '#f2c14e' ...    one photograph behind coloured filters; calculated, so say so on the slide

X Y W H is the part of the picture that shows the object. Results: OUT/1.jpg, OUT/2.jpg, ...
`photos` also checks that nothing but the sample changed: it compares a strip of background along the picture's left edge."""
import pathlib, subprocess, sys

def magick(*a, **k): return subprocess.run(['magick', *map(str, a)], check=True, capture_output=True, **k).stdout
def mean(*a): return [float(v) for v in magick(*a, '-colorspace', 'RGB', '-resize', '1x1!', '-format', '%[fx:r] %[fx:g] %[fx:b]', 'info:').split()]

if len(sys.argv) < 8: sys.exit(__doc__)
kind, box, out, rest = sys.argv[1], [int(v) for v in sys.argv[2:6]], pathlib.Path(sys.argv[6]), sys.argv[7:]
out.mkdir(parents=True, exist_ok=True)
crop = ['-crop', f'{box[2]}x{box[3]}+{box[0]}+{box[1]}', '+repage']

if kind == 'photos':
    size = [magick('identify', '-format', '%w %h', f).split() for f in rest]
    if any(s != size[0] for s in size): sys.exit(f'The photographs differ in size: {size}. Same camera, same place, no zoom.')
    w, h = map(int, size[0]); edge = ['-crop', f'{max(8, w//25)}x{h//2}+0+0', '+repage']; first = mean(rest[0], *edge)
    for i, f in enumerate(rest, 1):
        magick(f, *crop, '-quality', 84, out/f'{i}.jpg'); m = mean(f, *edge)
        off = max(abs(a - b)/max(b, .01) for a, b in zip(m, first))
        print(f'{i}.jpg  {f}  background {off:.0%} off the first' + ('   LIGHT OR EXPOSURE CHANGED: shoot it again' if off > .06 else ''))
elif kind == 'jpeg':
    photo, qualities = rest[0], rest[1:]
    for i, q in enumerate(qualities, 1):
        data = magick(photo, '-strip', '-quality', q, 'jpg:-'); magick('jpg:-', *crop, '-quality', 94, out/f'{i}.jpg', input=data)
        print(f'{i}.jpg  quality {q}: the whole photograph is {len(data)/1000:.0f} KB')
elif kind == 'filter':
    photo, colours = rest[0], rest[1:]; clear = mean(photo, *crop)
    for i, c in enumerate(colours, 1):
        magick(photo, *crop, '(', '+clone', '-fill', c, '-colorize', '100', ')', '-colorspace', 'RGB', '-compose', 'Multiply', '-composite', '-colorspace', 'sRGB', '-quality', 84, out/f'{i}.jpg')
        m = mean(out/f'{i}.jpg'); light = lambda v: .2126*v[0] + .7152*v[1] + .0722*v[2]
        print(f'{i}.jpg  {c}: {light(m)/light(clear):.0%} of the light left (calculated)')
else: sys.exit(__doc__)
