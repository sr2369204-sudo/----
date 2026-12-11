"""Turn a drawn glyph into Uthmani code points.

The PDF embeds a subset QCF page font that renumbers its glyphs, so the code in
the PDF is not a Unicode code point. This matches each glyph's outline against
the original QCF page font (downloaded once and cached in orig/) and returns the
code points that draw the same shape.

    python3 glyphdecode.py 31    # one page, for debugging
"""
import json,io,re,os,subprocess,urllib.request,pymupdf,unicodedata
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen
import bookparse
from bookparse import M,bbox_words,AR,doc
ORIG={}
def orig(P):
    if P in ORIG: return ORIG[P]
    fn=f'orig/p{P}.ttf'
    os.makedirs('orig',exist_ok=True)
    if not os.path.exists(fn):
        req=urllib.request.Request(f'https://verses.quran.foundation/fonts/quran/hafs/v1/ttf/p{P}.ttf',headers={'User-Agent':'curl/8'})
        open(fn,'wb').write(urllib.request.urlopen(req,timeout=60).read())
    import pickle
    pf=f'orig/p{P}.pkl'
    if os.path.exists(pf):
        ORIG[P]=pickle.load(open(pf,'rb'));return ORIG[P]
    f=TTFont(fn);gs=f.getGlyphSet();cm=f.getBestCmap()
    sigs={}
    for cp,g in cm.items():
        if 0xF000<=cp<=0xFFFF or cp>=0xFB00:
            s=sig(gs,g)
            if s: sigs.setdefault(s,[]).append(cp)
    ORIG[P]=sigs
    pickle.dump(sigs,open(pf,'wb'))
    return sigs
def sig(gs,g):
    p=RecordingPen();gs[g].draw(p)
    pts=[pt for op,args in p.value for pt in args if pt is not None]
    if not pts: return None
    mx=min(a for a,b in pts);my=min(b for a,b in pts)
    return tuple((round(a-mx),round(b-my)) for a,b in pts)
def page_glyphs(pn):
    pg=doc[pn-1]
    fonts={}
    for f in pg.get_fonts(full=True):
        m=re.search(r'QCF_P(\d+)',f[3])
        if m:
            n,ext,typ,buf=doc.extract_font(f[0])
            t=TTFont(io.BytesIO(buf))
            fonts.setdefault(int(m.group(1)),[]).append((t,t.getBestCmap(),t.getGlyphSet(),t.getGlyphOrder()))
    out=[]
    for t in pg.get_texttrace():
        m=re.search(r'QCF_P(\d+)',t['font'])
        if not m or t['type']!=0: continue
        P=int(m.group(1))
        for (uc,gid,org,bb) in t['chars']:
            if uc==32: continue
            cand=None
            fl=fonts.get(P,[])
            fl=fonts.get(P,[])
            for (tt,cm,gs,order) in fl:
                if cm and uc in cm and order.index(cm[uc])==gid: cand=(tt,gs,order);break
            if cand is None:
                for (tt,cm,gs,order) in fl:
                    if not cm and gid<len(order): cand=(tt,gs,order);break
            if cand is None: out.append((P,uc,gid,bb,None));continue
            tt,gs,order=cand
            s=sig(gs,order[gid])
            codes=orig(P).get(s,[])
            out.append((P,uc,gid,bb,codes))
    return out
if __name__=='__main__':
    import sys
    for g in page_glyphs(int(sys.argv[1])): print(g[0],chr(g[1]),g[2],[round(x) for x in g[3]],[hex(c) for c in (g[4] or [])])
