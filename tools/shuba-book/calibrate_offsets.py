"""Diagnostic: is a fixed offset enough to decode the PDF's glyph codes?

Run once, early, to see that it is not: the gap between the PDF's code and the
real Uthmani code point shifts inside a page, so arithmetic decoding is unsafe.
Kept so nobody tries it again.

    python3 calibrate_offsets.py
"""
import json,collections,pymupdf,re
from bookparse import *
votes=collections.defaultdict(collections.Counter)
for pn in range(29,81):
    for r in page_rows(pn):
        for (p,c) in r['raw']:
            cands={}
            for s in range(0,6):
                code=chr(0xFB30+ord(c)-s)
                m=M.get((p,code))
                if m:
                    for x in m:
                        if x[1]==r['ayah_printed']: cands[s]=x
            if len(cands)==1: votes[ord(c)][list(cands)[0]]+=1
for b in sorted(votes): print(hex(b),repr(chr(b)),dict(votes[b]))
