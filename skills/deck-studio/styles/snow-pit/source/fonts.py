"""Cuts the four fonts of this style from the variable Commissioner (SIL Open Font License, github.com/google/fonts, ofl/commissioner).
  uv run --with fonttools python fonts.py Commissioner-variable.ttf     writes ../fonts/*.ttf (Latin for all of Europe, figures, signs).
  For Greek add *range(0x370, 0x400) to the list below, for Cyrillic *range(0x400, 0x460); watch the size."""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset
here = os.path.dirname(os.path.abspath(__file__))
CUTS = {'Block': (800, 100, 100, 'Regular'), 'Thin': (190, 0, 0, 'Regular'), 'Text': (500, 100, 0, 'Regular'), 'Text-Bold': (750, 100, 0, 'Bold')}
for name, (w, flare, vol, style) in CUTS.items():
    f = instantiateVariableFont(TTFont(sys.argv[1]), {'wght': w, 'FLAR': flare, 'VOLM': vol, 'slnt': 0}, inplace=False)
    fam = 'Commissioner ' + name.split('-')[0]
    for r in list(f['name'].names):
        if r.nameID in (16, 17, 21, 22, 25): f['name'].removeNames(nameID=r.nameID)
    for i, v in {1: fam, 2: style, 3: f'{fam} {style}', 4: fam+('' if style == 'Regular' else ' Bold'), 6: 'Commissioner'+name}.items():
        f['name'].setName(v, i, 3, 1, 0x409); f['name'].setName(v, i, 1, 0, 0)
    f['OS/2'].usWeightClass = 700 if style == 'Bold' else 400
    f['OS/2'].fsSelection = (f['OS/2'].fsSelection & ~0x61) | (0x20 if style == 'Bold' else 0x40); f['head'].macStyle = 1 if style == 'Bold' else 0
    if 'STAT' in f: del f['STAT']
    o = subset.Options(); o.layout_features = ['kern', 'mark', 'mkmk', 'liga', 'tnum', 'lnum', 'locl', 'ccmp', 'case']; o.name_IDs = ['*']; o.name_languages = ['*']; o.notdef_outline = True; o.hinting = False
    s = subset.Subsetter(o); s.populate(unicodes=[*range(0x20, 0x7f), *range(0xa0, 0x180), *range(0x218, 0x21c), 0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2022, 0x2026, 0x2032, 0x2033, 0x20ac, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2248, 0x2264, 0x2265])
    s.subset(f); p = os.path.join(here, '../fonts', f'Commissioner-{name}.ttf'); f.save(p); print(name, os.path.getsize(p)//1024, 'KB', 'fsType', f['OS/2'].fsType)
