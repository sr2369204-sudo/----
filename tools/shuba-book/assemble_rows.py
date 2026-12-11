"""Join rows_*.json into final_rows.json, resolving each row to surah:ayah.

Uses the surah-start page index below and the Hafs word list to place each row:
the decoded words are matched as a sequence inside the ayah the printed number
points at. Rows it cannot place are printed as NOMATCH and are not silently
dropped.

    python3 assemble_rows.py
"""
import json,glob,re
from bookparse import M,Q
rows=[]
for f in sorted(glob.glob('rows_*.json'), key=lambda x:int(re.search(r'rows_(\d+)',x).group(1))):
    rows+=json.load(open(f))
rows=[r for r in rows if 31<=r['page']<=79]
# surah start per page (index)
start={31:1,33:3,34:4,35:5,36:6,37:7,39:8,40:9,41:10,42:11,43:12,44:14,45:16,46:17,48:19,49:20,50:21,51:22,52:24,53:25,54:26,55:27,56:28,57:30,58:31,59:34,60:35,61:37,62:38,63:41,64:44,65:46,66:48,67:52,68:56,69:58,70:63,71:67,72:72,73:75,74:78,75:83,76:88,77:95,78:102,79:109}
pages=sorted(start)
def last_surah(pn):
    nxt=[p for p in pages if p>pn]
    return start[nxt[0]]-1 if nxt else 114
# ayah words index
AY={}
for ch,vs in Q.items():
    for v in vs:
        s,a=map(int,v['key'].split(':'))
        AY[(s,a)]=[(w['p'],w['u']) for w in v['words'] if w['t']=='word']
import collections
# exemplar lookup: (P,char)->first word
def exemplar(P,ch):
    ms=M.get((P,ch))
    return ms
out=[];cur=1;lastay=0
for r in rows:
    pn=r['page']
    if pn in start: cur=max(cur,start[pn]) if False else cur
    hi=last_surah(pn)
    lo=cur
    # glyph words
    gw=[]
    for g in r['glyphs']:
        al=g['all']
        # candidate texts for this glyph
        gw.append(sorted({m[3] for m in al}))
    r['_gw']=gw
    # choose texts: single exemplar per glyph (all exemplars share word text hopefully)
    texts=[]
    for g in r['glyphs']:
        al=g['all']
        if not al: texts.append(None);continue
        texts.append(al[0][3])
    # merge continuation glyphs: consecutive glyphs with the same word text and same ayah -> one word
    words=[]
    for g,t in zip(r['glyphs'],texts):
        if t is None: words.append(None);continue
        words.append(t)
    r['_words']=words
out=rows
# sequential surah assignment
cur=None;res=[]
prev_page=None
for r in rows:
    pn=r['page'];n=r['ayah']
    if cur is None: cur=start[pn]
    if pn in start and start[pn]>cur: lo_s=cur  # keep continuing
    hi=last_surah(pn)
    # allowed surahs: from cur to hi
    ws=[w for w in r['_words']]
    found=None
    for s in range(cur,hi+1):
        if (s,n) not in AY: continue
        seq=AY[(s,n)]
        # try to match word sequence (merge duplicate glyph words)
        wl=[w for w in ws if w]
        # collapse: for words with 2 glyph chars, text repeats; try both raw and de-duped
        for cand in (wl,[w for i,w in enumerate(wl) if i==0 or w!=wl[i-1]]):
            L=len(cand)
            for i in range(len(seq)-L+1):
                if [x[1] for x in seq[i:i+L]]==cand:
                    found=(s,[x[0] for x in seq[i:i+L]],cand);break
            if found:break
        if found:break
    res.append((r,found))
    if found: cur=found[0]
nf=sum(1 for r,f in res if not f)
print(len(res),'rows',nf,'unmatched')
for r,f in res:
    if not f: print('NOMATCH',r['page'],r['ayah'],r['ruling'][:50],r['_words'])
json.dump([{'page':r['page'],'ayah':r['ayah'],'ruling':r['ruling'],'surah':f[0] if f else None,'pos':f[1] if f else None,'hafs':f[2] if f else r['_words']} for r,f in res],open('final_rows.json','w'),ensure_ascii=False)
