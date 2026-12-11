"""Decode one chunk of table pages into rows_<from>_<to>.json.

Run in chunks of about seven pages, from a work dir that holds ih.pdf,
qwords.json and the script files: the first run of a page downloads its QCF
font, and a whole-book run takes longer than a command may run.

    python3 build_rows.py 31 36
"""
import json,re,sys,unicodedata
from glyphdecode import page_glyphs
from bookparse import M,bbox_words,AR
def rev(w):
    return unicodedata.normalize('NFKC',w)[::-1]
rows_all=[]
for pn in range(int(sys.argv[1]),int(sys.argv[2])+1):
    ws=bbox_words(pn)
    anchors=[]
    for x0,y0,x1,y1,t in ws:
        tt=t.translate(AR).strip()
        if x0>440 and x0<480 and re.fullmatch(r'\d{1,3}',tt) and 130<y0<760: anchors.append(((y0+y1)/2,int(tt)))
    anchors.sort()
    gl=page_glyphs(pn)
    for i,(y,n) in enumerate(anchors):
        lo=(anchors[i-1][0]+y)/2 if i>0 else y-25
        hi=(anchors[i+1][0]+y)/2 if i+1<len(anchors) else y+25
        rt=sorted([w for w in ws if lo<=(w[1]+w[3])/2<hi and 150<w[0]<440],key=lambda w:-w[2])
        ruling=' '.join(rev(w[4]) for w in rt if re.search(r'[\u0600-\u06ff\ufb50-\ufeff]',w[4]) and w[4].strip() not in ('الآية','رواية'))
        ruling=ruling.replace('ـ','')
        gs=sorted([g for g in gl if lo<=(g[3][1]+g[3][3])/2<hi and g[3][0]>370],key=lambda g:-g[3][0])
        cand=[]
        for P,uc,gid,bb,codes in gs:
            hits=[]
            allm=[]
            for c in (codes or []):
                for m in M.get((P,chr(c)),[]):
                    allm.append(m)
                    if m[1]==n: hits.append(m)
            cand.append({'P':P,'hits':hits,'all':allm,'ncodes':len(codes or [])})
        rows_all.append({'page':pn,'ayah':n,'ruling':ruling,'glyphs':cand})
json.dump(rows_all,open(f'rows_{sys.argv[1]}_{sys.argv[2]}.json','w'),ensure_ascii=False)
bad=0
for r in rows_all:
    ok=all(len(g['hits'])>=1 for g in r['glyphs']) and r['glyphs']
    if not ok: bad+=1; print('BAD',r['page'],r['ayah'],r['ruling'],[(g['ncodes'],len(g['hits']),[(m[0],m[1],m[2],m[3]) for m in g['all']]) for g in r['glyphs'] if not g['hits']])
print(len(rows_all),'rows',bad,'bad')
