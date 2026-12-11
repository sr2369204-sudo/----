"""Write the app's dataset (v3) from dataset_raw.json.

Two book rows can land on the same word (for example 6:95, 10:1, 40:1); the
first one wins, which is how the committed asset was produced. Verses and word
positions are written in numeric order and the JSON is compact, so a plain
diff against assets/shuba/hafs-shuba-diff.json shows only real changes.

    python3 write_app_dataset.py dataset_raw.json out.json
    diff out.json ../../assets/shuba/hafs-shuba-diff.json
"""
import json, sys

SOURCE = ('أحسن صحبة في رواية الإمام شعبة، توفيق إبراهيم ضمرة، عمّان 2007، '
          'فصل الكلمات المشكلة (ص 31-79)')


def build(raw):
    items = {}
    for row in raw['rows']:
        verse = items.setdefault(row['key'], {})
        verse.setdefault(str(row['pos']), {
            'h': row['h'], 's': row['s'], 'k': row['k'], 'p': row['page'],
        })
    def numeric(key):
        return tuple(int(part) for part in key.split(':'))

    ordered = {key: dict(sorted(items[key].items(), key=lambda kv: int(kv[0])))
               for key in sorted(items, key=numeric)}
    return {'v': 3, 'source': SOURCE, 'items': ordered}


def main(raw_path, out_path):
    doc = build(json.load(open(raw_path, encoding='utf-8')))
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print(len(doc['items']), 'verses,',
          sum(len(v) for v in doc['items'].values()), 'words ->', out_path)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
