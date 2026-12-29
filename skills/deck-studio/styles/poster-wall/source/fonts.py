"""Cuts the five font files from the variable originals (both under the SIL Open Font License, neither with a reserved name).
Needs fonttools. Run: python3 fonts.py <folder with BodoniModa.ttf, Archivo.ttf>"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont as cut
from fontTools import subset
KEEP = [*range(0x20, 0x7f), *range(0xa0, 0x180), 0x218, 0x219, 0x21a, 0x21b, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2022, 0x2026, 0x2039, 0x203a, 0x20ac, 0x2212, 0x2190, 0x2192, 0x2191, 0x2193, 0xd7, 0x2032]
for src, axes, out, fam, style, wt in [
    ('BodoniModa.ttf', dict(wght=900, opsz=24), 'BodoniModa-Black', 'Bodoni Moda', 'Black', 900),
    ('BodoniModa.ttf', dict(wght=800, opsz=11), 'BodoniModa-TextExtraBold', 'Bodoni Moda', 'ExtraBold', 800),
    ('BodoniModa.ttf', dict(wght=500, opsz=11), 'BodoniModa-TextMedium', 'Bodoni Moda', 'Medium', 500),
    ('Archivo.ttf', dict(wght=800, wdth=62), 'ArchivoExtraCondensed-ExtraBold', 'Archivo ExtraCondensed', 'ExtraBold', 800),
    ('Archivo.ttf', dict(wght=600, wdth=66), 'ArchivoExtraCondensed-SemiBold', 'Archivo ExtraCondensed', 'SemiBold', 600)]:
    f = cut(TTFont(sys.argv[1] + '/' + src), axes); o = subset.Options(); o.layout_features = ['kern', 'liga', 'mark', 'mkmk', 'ccmp', 'locl', 'tnum', 'lnum', 'frac', 'case']; o.name_IDs = ['*']; o.hinting = False
    s = subset.Subsetter(o); s.populate(unicodes=KEEP); s.subset(f); n = f['name']
    for i, v in ((1, f'{fam} {style}'), (2, 'Regular'), (4, f'{fam} {style}'), (6, out), (16, fam), (17, style)): n.setName(v, i, 3, 1, 0x409)
    f['OS/2'].usWeightClass = wt; f.save(f'../fonts/{out}.ttf'); print(out, 'tnum' in str([r.FeatureTag for r in f['GSUB'].table.FeatureList.FeatureRecord]))
