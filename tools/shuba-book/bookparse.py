"""Layout of the book's table pages: where the rows are and what each row says.

A row is anchored by the printed ayah number in the outer margin; everything
between two anchors is one row. This module exposes `bbox_words` (word boxes
from pdftotext -bbox) and `page_rows` (rows with their printed ruling line and
the raw glyph cells). Import it; do not run it except to print one page.

    python3 bookparse.py 31
"""
import json,re,subprocess,unicodedata,pymupdf,html,sys
Q=json.load(open('qwords.json'))
# map (page, code) -> (surah, ayah, pos, text)
M={}
for ch,vs in Q.items():
    for v in vs:
        for w in v['words']:
            if w['t']=='word' and w['c']:
                [M.setdefault((w['pg'],cc),[]).append((int(ch),int(v['key'].split(':')[1]),w['p'],w['u'])) for cc in w['c']]
OFF={}
AR=str.maketrans('٠١٢٣٤٥٦٧٨٩','0123456789')
def bbox_words(pn):
    out=subprocess.run(['pdftotext','-bbox','-f',str(pn),'-l',str(pn),'ih.pdf','-'],capture_output=True,text=True).stdout
    ws=[]
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>',out):
        x0,y0,x1,y1=map(float,m.groups()[:4]);ws.append((x0,y0,x1,y1,unicodedata.normalize('NFKC',html.unescape(m.group(5)))))
    return ws
doc=pymupdf.open('ih.pdf')
def page_rows(pn):
    pg=doc[pn-1]
    ws=bbox_words(pn)
    # ayah number anchors: tokens of digits at x>445
    anchors=[]
    for x0,y0,x1,y1,t in ws:
        tt=t.translate(AR)
        if x0>440 and re.fullmatch(r'\d{1,3}',tt.strip()) and y0>130 and y0<760:
            anchors.append(((y0+y1)/2,int(tt),t))
    # qcf spans
    qs=[]
    for b in pg.get_text('dict')['blocks']:
        for l in b.get('lines',[]):
            for s in l['spans']:
                if s['font'].startswith('QCF_P'):
                    qs.append(((s['bbox'][1]+s['bbox'][3])/2,int(s['font'].split('QCF_P')[1].split(',')[0]),s['text'],s['bbox'][0]))
    anchors.sort()
    rows=[]
    for i,(y,n,raw) in enumerate(anchors):
        lo=(anchors[i-1][0]+y)/2 if i>0 else y-25
        hi=(anchors[i+1][0]+y)/2 if i+1<len(anchors) else y+25
        rt=[w for w in ws if lo<=(w[1]+w[3])/2<hi and 160<w[0]<440]
        rt.sort(key=lambda w:-w[2])
        ruling=' '.join(w[4][::-1] if False else w[4] for w in rt if not re.fullmatch(r'[\x00-\x7f\u00a0-\u00ff\uf000-\uf8ff]+',w[4]))
        cells=[q for q in qs if lo<=q[0]<hi]
        cells.sort(key=lambda q:-q[3])
        words=[]
        for q in cells:
            for ch in q[2]:
                if ch.strip(): words.append((q[1],ch))
        dec=[M.get((p,chr(ord(c)+OFF.get(p,0xFB30)))) for p,c in words]
        rows.append({'page':pn,'ayah_printed':n,'ruling':ruling,'raw':[(p,c) for p,c in words],'dec':dec,'y':y})
    return rows
if __name__=='__main__':
    for r in page_rows(int(sys.argv[1])): print(r['ayah_printed'],r['ruling'],r['dec'])
