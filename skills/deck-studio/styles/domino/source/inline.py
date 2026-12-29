#!/usr/bin/env python3
"""Puts source/domino.js into deck.html (or the file you name), between its two marks. Run: python3 source/inline.py [deck.html]"""
import pathlib, sys
here = pathlib.Path(__file__).resolve().parent; page = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else here.parent / 'deck.html'
a, b = '/* domino.js */\n', '/* end domino.js */'; t = page.read_text(); i, j = t.index(a) + len(a), t.index(b)
page.write_text(t[:i] + (here / 'domino.js').read_text() + t[j:]); print('laid into', page.name)
