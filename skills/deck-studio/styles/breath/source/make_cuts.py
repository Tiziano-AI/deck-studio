"""Five fixed voices out of one variable font.

  python3 make_cuts.py RobotoFlex.ttf ../fonts        (needs fontTools)

Each voice becomes an ordinary font file with its own family name, so that a browser and PowerPoint
both use it by name. Two things are built in, so that nobody has to remember them:
- letterspacing: heavy letters stand far enough apart to stay letters from the back of the room;
- line metrics: a capital sits exactly in the middle of its line, whatever the line height. With
  line-height .711 the line box IS the capital, so a silence in pixels is a silence on the slide.
"""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

#            width weight optical  space added after each letter, in em
VOICES = {
    "Whisper": (151, 330, 144, .010),
    "Say":     (84,  500, 72,  .006),
    "Hurry":   (52,  520, 72,  .014),
    "Shout":   (58,  790, 144, .044),
    "Land":    (151, 900, 144, .034),
}
KEEP = [*range(0x20, 0x530), *range(0x1E00, 0x2000), *range(0x2000, 0x2300)]   # Latin, Greek, Cyrillic, signs

def cut(source, name, width, weight, optical, space):
    font = instancer.instantiateVariableFont(TTFont(source), {
        **{a.axisTag: a.defaultValue for a in TTFont(source)["fvar"].axes},
        "wdth": width, "wght": weight, "opsz": optical}, inplace=False)
    options = subset.Options(layout_features=["*"], name_IDs=["*"], notdef_outline=True, hinting=False)
    s = subset.Subsetter(options); s.populate(unicodes=KEEP); s.subset(font)
    em = font["head"].unitsPerEm
    advances = font["hmtx"].metrics
    for glyph, (advance, bearing) in advances.items():
        if advance: advances[glyph] = (advance + round(space * em), bearing)
    if name == "Whisper":                                 # so wide and light that a full stop drifts off its word
        cmap, glyf = font.getBestCmap(), font["glyf"]
        pull = round(.05 * em)
        for glyph in {cmap[ord(c)] for c in ".,!"}:
            glyf[glyph].coordinates.translate((-pull, 0)); glyf[glyph].recalcBounds(glyf)
            advance, bearing = advances[glyph]; advances[glyph] = (advance - pull, bearing - pull)
    capital, below = font["OS/2"].sCapHeight, round(.2305 * em)
    head, os2 = font["hhea"], font["OS/2"]
    head.ascent, head.descent, head.lineGap = capital + below, -below, 0
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = capital + below, -below, 0
    os2.usWeightClass, os2.usWidthClass = 400, 5
    os2.fsSelection = (os2.fsSelection & ~0b100001) | 0b11000000
    font["head"].macStyle = 0
    family = f"Breath {name}"
    for i in (16, 17, 21, 22, 25): font["name"].removeNames(nameID=i)
    for i, text in {1: family, 2: "Regular", 3: f"{family} 1.0", 4: family, 6: f"Breath{name}-Regular"}.items():
        font["name"].removeNames(nameID=i); font["name"].setName(text, i, 3, 1, 0x409)
    font["name"].setName("A fixed, respaced cut of Roboto Flex. Same licence: SIL Open Font License 1.1.", 10, 3, 1, 0x409)
    if "STAT" in font: del font["STAT"]
    return font

if __name__ == "__main__":
    source, out = sys.argv[1], Path(sys.argv[2])
    for name, values in VOICES.items():
        path = out / f"Breath{name}.ttf"
        cut(source, name, *values).save(path)
        print(path.name, path.stat().st_size)
