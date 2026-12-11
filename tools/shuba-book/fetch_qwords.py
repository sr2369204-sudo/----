"""Download the Hafs word data used to identify the book's words.

For every surah, stores each word's position, its Uthmani text and its QCF page
code (`c`), which is what ties a printed glyph back to a word.

    python3 fetch_qwords.py      # -> qwords.json (~6 MB)

Source: https://api.quran.com/api/v4/verses/by_chapter/<n>?words=true
"""
import json,urllib.request,sys,concurrent.futures as cf
def get(ch):
    for t in range(4):
        try:
            u=f"https://api.quran.com/api/v4/verses/by_chapter/{ch}?words=true&word_fields=code_v1,text_uthmani&per_page=300&fields=text_uthmani"
            return ch,json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"curl/8.0","Accept":"application/json"}),timeout=60))
        except Exception as e: err=e
    raise err
out={}
with cf.ThreadPoolExecutor(3) as ex:
    for ch,j in ex.map(get,range(1,115)):
        out[ch]=[{'key':v['verse_key'],'words':[{'p':w['position'],'t':w['char_type_name'],'u':w.get('text_uthmani'),'c':w.get('code_v1'),'pg':w.get('page_number')} for w in v['words']]} for v in j['verses']]
        print(ch,len(j['verses']),j.get('pagination',{}).get('total_records'),file=sys.stderr)
json.dump(out,open('qwords.json','w'),ensure_ascii=False)
