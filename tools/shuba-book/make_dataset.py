"""Mark the words that differ between Hafs and the Shuba text.

final_rows.json + qwords.json + shuba.json -> dataset_raw.json: one entry per
marked word, with the book's page, the ruling line it sits under, and flags for
anything the book disagrees with itself about. `OV` holds the rows whose printed
ayah number is wrong or whose glyph does not resolve; read the comments there.

    python3 make_dataset.py
"""
import json,re,collections,unicodedata
S=json.load(open('shuba.json'));Q=json.load(open('qwords.json'))
SA={(a[0],a[1]):a[4] for pg in S['pages'] for a in pg['a']}
def toks(t):
    return [w for w in t.split() if not all((0x06D6<=ord(c)<=0x06DE) or ord(c)>=0xF000 or ord(c)==0x06E9 for c in w)]
HW={}
for ch,vs in Q.items():
    for v in vs:
        s,a=map(int,v['key'].split(':'))
        HW[(s,a)]=[(w['p'],w['u']) for w in v['words'] if w['t']=='word']
MARKS=set(range(0x064B,0x0653))|{0x0670,0x06E1,0x06E2,0x06E4,0x06E5,0x06E6,0x06EA,0x06EB,0x06EC,0x06ED,0x08F0,0x08F1,0x08F2,0x06DF,0x06E0,0x06E3,0x06E7,0x06E8,0x0653,0x0654,0x0655,0x065C,0x065D,0x065E,0x06D6,0x06D7,0x06D8,0x06D9,0x06DA,0x06DB,0x06DC,0x06DD,0x06DE}
def rasm(w):
    w=''.join(c for c in w if ord(c) not in MARKS and ord(c)!=0x640)
    return w.replace('ٱ','ا').replace('ى','ي').replace('ـ','')
NORM={'ْ':'ۡ','ٰ':'ٰ','ٖ':'ٍ','ٗ':'ً','ٞ':'ٌ','ٓ':'ٓ'}
def marks(w):
    return ''.join(NORM.get(c,c) for c in w if ord(c) in MARKS and ord(c) not in (0x06D6,0x06D7,0x06D8,0x06D9,0x06DA,0x06DB,0x06DC,0x06E2,0x06E5,0x06E6,0x06DF))
rows=json.load(open('final_rows.json'))
out=[];flags=[]
OV={(33,27):(3,None),(33,37):(3,None),(46,2):(18,None),(48,96):(18,None),(53,35):(24,None),(57,54):(30,None),(60,1):(36,None),(76,20):(90,None)}
for r in rows:
    s=r['surah'];a=r['ayah']
    if s is None and (r['page'],a) in OV:
        s=OV[(r['page'],a)][0]
        if (r['page'],a)==(46,2): a=1
        hw=HW[(s,a)];st=toks(SA[(s,a)])
        texts={t for t in r['hafs'] if t}
        js=[j for j in range(len(hw)) if (hw[j][1] in texts or (r['page'],a)==(76,20)) and j<len(st) and (rasm(st[j])!=rasm(hw[j][1]) or marks(st[j])!=marks(hw[j][1]))]
        if (r['page'],a)==(76,20): js=[j for j in js if rasm(st[j])!=rasm(hw[j][1])]
        if (r['page'],r['ayah'])==(46,2): js=[j for j in range(len(hw)) if hw[j][1] in texts]
        if (r['page'],a)==(60,1): js=[0]
        if (r['page'],a)==(46,2): js=[j for j in js]
        for j in js:
            ruling=r['ruling']
            k='إمالة' if re.search('إمال|أمال',ruling) else ('إدغام' if 'دغام' in ruling else ('حرف' if rasm(st[j])!=rasm(hw[j][1]) else 'تشكيل'))
            out.append({'key':f'{s}:{a}','pos':j+1,'h':hw[j][1],'s':st[j],'k':k,'page':r['page'],'ruling':ruling,'flags':['located by word text, not by glyph (page %d, printed ayah %d)'%(r['page'],r['ayah'])]})
        if not js: flags.append({**r,'flag':'not located'})
        continue
    if s is None:
        flags.append({**r,'flag':'not located'});continue
    hw=HW[(s,a)];st=toks(SA[(s,a)])
    hl=[x[1] for x in hw]
    L=len(r['pos'])
    seqs=[i for i in range(len(hl)-L+1) if hl[i:i+L]==r['hafs'][:L] or hl[i:i+L]==r['hafs']]
    cand=[]
    for i in seqs:
        pos=list(range(i,i+L))
        diffs=[j for j in pos if j<len(st) and (rasm(st[j])!=rasm(hl[j]) or marks(st[j])!=marks(hl[j]))]
        cand.append((i,diffs))
    flag=[]
    if len(st)!=len(hl): flag.append('shuba text word count differs from hafs in this ayah; alignment unverified')
    # choose occurrence
    extra=[]
    if len(cand)>1:
        dd=[c for c in cand if c[1]]
        if dd:
            ch=dd[0]; extra=dd[1:]
            if len(dd)<len(cand): flag.append('word repeats in ayah (%d places); only the %d that differ in the text are marked'%(len(cand),len(dd)))
            if len(dd)>1: flag.append('row marks %d places in the same ayah'%len(dd))
        else:
            ch=cand[0]; flag.append('word repeats in ayah (%d places); no place differs in the text; first taken'%len(cand))
    else: ch=cand[0]
    i,diffs=ch
    pos=list(range(i,i+L))
    use=diffs if diffs else pos[:1]
    if len(diffs)>1:
        ruling0=r['ruling']
        im=[j for j in diffs if '\u065c' in st[j]]
        if re.search('إمال|أمال',ruling0) and im: use=im
        else:
            rr=[j for j in diffs if rasm(st[j])!=rasm(hl[j])]
            if rr: use=rr
            else:
                def strip(w): return ''.join(c for c in marks(w) if c not in 'ۭۢ')
                import difflib
                sc={j:1-difflib.SequenceMatcher(None,strip(st[j]),strip(hl[j])).ratio() for j in diffs}
                m=max(sc.values());use=[j for j in diffs if sc[j]>=m-1e-9 and sc[j]>0] or diffs
        if len(use)>1: flag.append('several words in the cell differ')
        else: flag=[f for f in flag if f!='several words in the cell differ']
    if not diffs: flag.append('no visible text difference between hafs and the shuba text')
    ruling=r['ruling']
    targets=[(j,flag) for j in use]
    for e in extra:
        targets+= [(j,flag) for j in e[1][:1]]
    for j,flag in targets:
        w_h=hl[j];w_s=st[j] if j<len(st) else ''
        if re.search('إمال|أمال',ruling): k='إمالة'
        elif 'دغام' in ruling: k='إدغام'
        elif rasm(w_s)!=rasm(w_h): k='حرف'
        else: k='تشكيل'
        out.append({'key':f'{s}:{a}','pos':j+1,'h':w_h,'s':w_s,'k':k,'page':r['page'],'ruling':ruling,'flags':flag})
json.dump({'rows':out,'not_located':flags},open('dataset_raw.json','w'),ensure_ascii=False)
print(len(rows),'book rows ->',len(out),'marked words; not located',len(flags))
c=collections.Counter(int(x['key'].split(':')[0]) for x in out)
print(sorted(c.items()))
print([ (x['key'],x['pos'],x['h'],x['s'],x['k']) for x in out if x['key'].startswith('20:')])
fc=collections.Counter(f for x in out for f in x['flags']);print(fc)
