"""Static, Latin-only cuts of Archivo (variable). fonts.py ARCHIVO.ttf OUTDIR"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset
src,out=sys.argv[1:]
U=set(range(0x20,0x7f))|set(range(0xa0,0x180))|{0x2013,0x2014,0x2018,0x2019,0x201c,0x201d,0x2022,0x2026,0x20ac,0x2212,0x00d7,0x2190,0x2191,0x2192,0x2193}
for fam,sty,wg,wd in (('Archivo Expanded ExtraBold','ExtraBold',800,125),('Archivo SemiExpanded SemiBold','SemiBold',600,112),('Archivo SemiExpanded ExtraBold','ExtraBold',800,112)):
    f=instantiateVariableFont(TTFont(src),{'wght':wg,'wdth':wd})
    o=subset.Options(); o.layout_features=['kern','liga','tnum','lnum','mark','mkmk','ccmp','locl']; o.name_IDs=['*']; o.notdef_outline=True
    s=subset.Subsetter(o); s.populate(unicodes=U); s.subset(f)
    for i,v in ((1,fam),(2,'Regular'),(4,fam),(6,fam.replace(' ',''))): f['name'].setName(v,i,3,1,0x409)
    for i in (16,17,21,22,25): f['name'].removeNames(nameID=i)
    f['OS/2'].usWeightClass=wg; f.save(f"{out}/{fam.replace(' ','')}.ttf")
