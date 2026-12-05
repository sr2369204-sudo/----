#!/usr/bin/env python3
"""Builds the lengthening and gemination table of Quran Lab's feedback engine.

The method is the one https://sdk.quranlab.ai/docs/engine ("Lengthening and shadda": make this table
once) and https://sdk.quranlab.ai/docs/reference ("The join") give, and nothing else:

  units, first = tj3.phones_to_tj3_units([[p] for p in row["phones"]])   # quran-g2p, the join
  unit i of model.reference is made of the phones k with first[k] == i; a '|' unit has none.

  lengthening: each unit holding a phone with a `length` (kind madd) gets an entry
      unit    its position in the path, the units without the word bars
      class   lazim  if one of its rule ids starts with R187, R188 or R011_MUQATTAAT,
              else muttasil if one starts with R185_MUTTASIL,
              else free if one starts with R186_MUNFASIL, R189_AARED or R184_SILAH_KUBRA,
              else fixed2
      scoring the `scoring` of its `length`
      rule    the rule id that gave the class (engine page, "Where the books state this rule")
  geminate: the path position of each unit made of a `geminated` phone, with its rule id for
      the citation (the first the letter carries of the six listed ones; none for a shadda of
      the word's own spelling, and none at the 338 noon-into-ra/lam places).

Usage (needs quran-g2p at 7eeba12 and the dataset files beside it):
  python3 scripts/build-quranlab-phonetics-table.py --g2p DIR --data DIR --out src/features/recitation/quranlab-phonetics-table.json
"""
import argparse, hashlib, json, re, sys, unicodedata

ap = argparse.ArgumentParser()
ap.add_argument('--g2p', required=True)
ap.add_argument('--data', required=True)
ap.add_argument('--out', required=True)
a = ap.parse_args()
sys.path.insert(0, a.g2p + '/src')
from quran_g2p import tokenlayer_tj3 as tj3

LAZIM = ('R187', 'R188', 'R011_MUQATTAAT')
MUTTASIL = ('R185_MUTTASIL',)
FREE = ('R186_MUNFASIL', 'R189_AARED', 'R184_SILAH_KUBRA')
GEM_RULES = ['R141_IDGHAM_GHUNNA', 'R141_IDGHAM_GHUNNA_NAQIS', 'R142_IDGHAM_BILA_GHUNNA',
             'R160_MUTAMATHILAYN', 'R170_GHUNNA_MUSHADDADAH', 'R133_R160_IDGHAM_KAMIL']
FIXED2 = ('R181_BADAL', 'R121_MADD_EWAD', 'R180_PAUSAL_GLIDE')

def first_with(rules, prefixes):
    for r in rules:
        if r.startswith(prefixes):
            return r
    return None

def classify(rules):
    r = first_with(rules, LAZIM)
    if r: return 'lazim', r
    r = first_with(rules, MUTTASIL)
    if r: return 'muttasil', r
    r = first_with(rules, FREE)
    if r: return 'free', r
    for r in FIXED2:
        if r in rules: return 'fixed2', r
    return 'fixed2', 'R180_TABEEI'

def ends_noon(word):
    letters = [c for c in word if '\u0621' <= c <= '\u064a']
    return bool(letters) and letters[-1] == '\u0646'

table, used, stats = {}, set(), dict(ayat=0, madd=0, gem=0, noon_places=0, multi_gem=0, class_counts={})
for line in open(a.data + '/quran_phonetics.jsonl', encoding='utf-8'):
    row = json.loads(line)
    phones = row['phones']
    units, first = tj3.phones_to_tj3_units([[p] for p in phones])
    by_unit = {}
    for k, p in enumerate(phones):
        by_unit.setdefault(first[k], []).append(p)
    pos, lengthening, geminate, grule = 0, [], [], []
    for i, u in enumerate(units):
        if u == tj3.WORD:
            continue
        mine = by_unit[i]
        rules = list(dict.fromkeys(r for p in mine for r in p.get('rules', []) if r != 'EMIT'))
        madd = [p for p in mine if 'length' in p and p['kind'] == 'madd']
        if madd:
            cls, rid = classify(rules)
            lengthening.append({'unit': pos, 'class': cls, 'scoring': madd[0]['length']['scoring'], 'rule': rid})
            stats['class_counts'][cls] = stats['class_counts'].get(cls, 0) + 1
        if any(p['geminated'] for p in mine):
            carried = [r for r in GEM_RULES if r in rules]
            rid = carried[0] if carried else None
            if len(carried) > 1: stats['multi_gem'] += 1
            geminate.append(pos); grule.append(rid)
        pos += 1
    table[f"{row['surah']}:{row['ayah']}"] = [lengthening, geminate, grule, row, units, first]
    stats['ayat'] += 1

# second pass: the noon-into-ra/lam places (a geminate ra or lam that starts its word, after a written word
# that ends in noon with no noon among its phones) show no citation
out = {}
for key, (lengthening, geminate, grule, row, units, first) in table.items():
    phones = row['phones']
    words = row['text'].split()
    aligned = len(words) == max(p['word_index'] for p in phones) + 1
    path_units = [i for i, u in enumerate(units) if u != tj3.WORD]
    for n, g in enumerate(geminate):
        i = path_units[g]
        ph = [p for k, p in enumerate(phones) if first[k] == i and p['geminated']][0]
        w = ph['word_index']
        starts_word = ph is next(p for p in phones if p['word_index'] == w)
        if aligned and w > 0 and starts_word and ph['base'] in ('reh', 'lam') and ends_noon(words[w - 1]) \
                and not any(p['word_index'] == w - 1 and p['base'] == 'noon' for p in phones):
            stats['noon_places'] += 1
            grule[n] = None
        if grule[n]: used.add(grule[n])
    for e in lengthening: used.add(e['rule'])
    stats['madd'] += len(lengthening); stats['gem'] += len(geminate)
    entry = {'lengthening': lengthening, 'geminate': geminate, 'geminate_rule': grule}
    out[key] = entry

rulings = {}
for l in open(a.data + '/rulings.jsonl', encoding='utf-8'):
    r = json.loads(l); rulings[r['rule_id']] = r
cites = [json.loads(l) for l in open(a.data + '/rule_citations.jsonl', encoding='utf-8')]
kept = sorted(used)
doc = {
    'format': 'quranlab-phonetics-table/1',
    'about': 'Lengthening and gemination per ayah, built by scripts/build-quranlab-phonetics-table.py from quran-tajweed-phonetics by the method of sdk.quranlab.ai/docs/engine and /docs/reference. Ayah key "surah:ayah". lengthening and geminate are the engine input; positions count the units without word bars.',
    'source': {'dataset_sha256': {f: hashlib.sha256(open(a.data + '/' + f, 'rb').read()).hexdigest()
                                   for f in ('quran_phonetics.jsonl', 'rulings.jsonl', 'rule_citations.jsonl')}},
    'rulings': {r: {'name_ar': rulings[r]['name_ar'], 'name_en': rulings[r]['name_en'], 'citation': rulings[r]['citation']}
                for r in kept if r in rulings},
    'rule_citations': [c for c in cites if c['rule_id'] in kept],
    'ayat': out,
}
s = json.dumps(doc, ensure_ascii=False, separators=(',', ':'))
open(a.out, 'w', encoding='utf-8').write(s)
print(json.dumps({**stats, 'bytes': len(s.encode()), 'rules_kept': len(kept),
                  'missing_from_rulings': [r for r in kept if r not in rulings]}, indent=1))
