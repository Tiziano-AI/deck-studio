#!/usr/bin/env python3
"""Young Serif with its own lining figures as the normal ones.

The font's default figures are old-style and its 1 looks like a small I, so £11.20 reads "£II.20".
The lining set is already inside; this points the characters 0-9 (and the pound, if it has a lining twin) at it,
so HTML and PowerPoint show the same thing. Needs fonttools: lining.py YoungSerif-Regular.ttf out.ttf"""
import sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1]); gsub = f["GSUB"].table
swap = {}
for rec in gsub.FeatureList.FeatureRecord:
    if rec.FeatureTag == "lnum":
        for i in rec.Feature.LookupListIndex:
            for st in gsub.LookupList.Lookup[i].SubTable:
                swap.update(getattr(getattr(st, "ExtSubTable", st), "mapping", {}))
for t in f["cmap"].tables:
    for code, name in list(t.cmap.items()):
        if code in range(48, 58) or code == 0xA3:
            t.cmap[code] = swap.get(name, name)
f.save(sys.argv[2]); print({k: v for k, v in swap.items()})
