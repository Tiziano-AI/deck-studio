"""Cuts the two weights of Gabarito from the variable original (SIL Open Font License 1.1).
    uv run --with fonttools python3 fonts.py path/to/Gabarito.ttf"""
import pathlib, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
out = pathlib.Path(__file__).resolve().parent.parent / 'fonts'
for name, w in ('Regular', 400), ('Black', 900):
    f = instantiateVariableFont(TTFont(sys.argv[1]), {'wght': w}, updateFontNames=True)
    f.save(out / f'Gabarito-{name}.ttf')
    print(name, w, (out / f'Gabarito-{name}.ttf').stat().st_size)
