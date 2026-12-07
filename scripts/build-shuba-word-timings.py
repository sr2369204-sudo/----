#!/usr/bin/env python3
"""Writes src/features/reader/data/shuba-word-timings.ts.

Only the words the reader can actually offer are kept: the 466 words the
`assets/shuba/hafs-shuba-diff.json` dataset marks as written differently in the
Shuba mushaf. The full QUA file (80,659 words) is never copied into the app, as
the QUA Dataset License 1.0 does not allow the timing data to be republished or
handed out for download.

Inputs
------
* `--qua-zip`  the QUA release asset for this recording, v5.1.0:
  https://github.com/QUD-Technologies/quranic-universal-audio/releases/download/v5.1.0/saber_abdulhakam_shubah_way2quran.zip
  (`word_timestamps.json.gz`: rows = [ref, start_ms, end_ms, canonical,
  silence_after_ms, words], words = [[word_index, start_ms, end_ms], ...]).
* `--page-words`  cache of the Hafs page words of every ayah that carries a
  difference, fetched once from the Quran.com API (mushaf 19) because the page's
  word positions are what `hafs-shuba-diff.json` counts in.

The page sometimes prints two words as one token ("بَعْدَ مَا", "إِلْ يَاسِينَ")
while the timing file counts them separately, so a page position is turned into
a timing-file word index by counting the parts of every token before it.
"""

import argparse
import gzip
import io
import json
import os
import re
import sys
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

ARABIC = re.compile('[\u0621-\u064A]')
API = 'https://api.quran.com/api/v4'

# The one word the two mushafs count differently: شعبة writes 15:7's first word
# joined ("لَوۡمَا") where the page and the timing file carry it as two words
# ("لَوْ" then "مَا"), so its sound runs to the end of the second one.
MERGED_WORDS = {'15:7:1': 2}


def page_parts(text):
    return [part for part in text.split() if ARABIC.search(part)]


def fetch_json(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'mushaf-app-build'})
    last = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)
        except Exception as error:  # noqa: BLE001 - retried below
            last = error
    raise RuntimeError(f'{url}: {last}')


def load_page_words(refs, cache_path):
    if os.path.exists(cache_path):
        with open(cache_path, encoding='utf-8') as handle:
            cached = json.load(handle)
        if all(ref in cached for ref in refs):
            return cached

    def page_of(ref):
        data = fetch_json(f'{API}/verses/by_key/{ref}?fields=page_number')
        return ref, data['verse']['page_number']

    with ThreadPoolExecutor(max_workers=8) as pool:
        pages = sorted({page for _, page in pool.map(page_of, refs)})

    def words_of(page):
        data = fetch_json(
            f'{API}/verses/by_page/{page}?language=ar&mushaf=19&words=true'
            '&word_fields=text_uthmani&per_page=300'
        )
        found = {}
        for verse in data['verses']:
            words = [word for word in verse['words'] if word.get('char_type_name') == 'word']
            found[verse['verse_key']] = [
                [int(word['position']), word.get('text_uthmani', '')] for word in words
            ]
        return found

    collected = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for found in pool.map(words_of, pages):
            collected.update(found)
    missing = [ref for ref in refs if ref not in collected]
    if missing:
        raise SystemExit(f'page words missing for {missing[:5]}')
    with open(cache_path, 'w', encoding='utf-8') as handle:
        json.dump(collected, handle, ensure_ascii=False)
    return collected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--qua-zip', default='/tmp/saber.zip')
    parser.add_argument('--diff', default='assets/shuba/hafs-shuba-diff.json')
    parser.add_argument('--page-words', default='/tmp/shuba-page-words.json')
    parser.add_argument('--out', default='src/features/reader/data/shuba-word-timings.ts')
    args = parser.parse_args()

    with open(args.diff, encoding='utf-8') as handle:
        diff = json.load(handle)['items']

    with zipfile.ZipFile(args.qua_zip) as archive:
        with archive.open('word_timestamps.json.gz') as raw:
            rows = json.load(gzip.GzipFile(fileobj=io.BytesIO(raw.read())))['rows']

    by_ref = {}
    for row in rows:
        by_ref.setdefault(row[0], []).append(row)

    page_words = load_page_words(sorted(diff), args.page_words)

    spans = {}
    for ref in sorted(diff, key=lambda key: (int(key.split(':')[0]), int(key.split(':')[1]))):
        surah, ayah = (int(part) for part in ref.split(':'))
        tokens = page_words[ref]
        counts = [len(page_parts(text)) for _, text in tokens]
        total = sum(counts)
        # A repeated ayah is timed twice in the same file; the take that covers
        # every word of the page is the one whose indices line up.
        candidates = [row for row in by_ref[ref] if len({word[0] for word in row[5]}) == total]
        row = candidates[-1] if candidates else by_ref[ref][-1]
        words = {word[0]: (word[1], word[2]) for word in row[5]}
        first = {}
        for word in row[5]:
            first.setdefault(word[0], (word[1], word[2]))

        starts = {}
        index = 1
        for position, count in zip((pos for pos, _ in tokens), counts):
            starts[position] = index
            index += count

        for position in diff[ref]:
            word_index = starts[int(position)]
            if word_index not in first:
                raise SystemExit(f'{ref}:{position} has no timing at word {word_index}')
            start, end = first[word_index]
            extra = MERGED_WORDS.get(f'{ref}:{position}')
            if extra:
                for offset in range(1, extra):
                    if word_index + offset in first:
                        end = first[word_index + offset][1]
            if not (row[1] <= start < end <= row[2]):
                raise SystemExit(f'{ref}:{position} sits outside its ayah span')
            spans[f'{surah}:{ayah}:{position}'] = (start, end)

    lines = []
    for key in sorted(spans, key=lambda k: tuple(int(p) for p in k.split(':'))):
        start, end = spans[key]
        lines.append(f"  '{key}': [{start}, {end}],")

    body = '\n'.join(lines)
    with open(args.out, 'w', encoding='utf-8') as handle:
        handle.write(HEADER + body + '\n};\n' + FOOTER)
    print(f'{len(spans)} words written to {args.out}')


HEADER = '''/**
 * Where the Shuba reading of each marked word sits inside its surah's recording.
 *
 * `surah:ayah:word position -> [start ms, end ms]` in the file
 * `https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/NNN.mp3` — the
 * whole-surah recording of رواية شعبة عن عاصم by صابر عبد الحكم. Only the words
 * the reader offers are here: the 466 words `hafs-shuba-diff.json` marks, never
 * the whole timing set. Source: Qur'anic Universal Audio (QUD) v5.1.0 word
 * timings for this exact recording, QUD Technologies, https://qud.dev, used
 * under the QUA Dataset License 1.0: §6(a) allows an application to use the
 * data to power its features as long as it does not offer it for download or
 * bulk retrieval, so nothing here exposes the rest of it; the §8(a) credit is
 * on the credits screen. Rebuilt by `scripts/build-shuba-word-timings.py`.
 *
 * The word position is the printed position inside its ayah — the same number
 * the page carries on every word and `hafs-shuba-diff.json` counts in. The
 * timing file numbers words the way شعبة divides them, which is the same
 * number everywhere except at 15:7, where شعبة joins "لَوْ مَا" into one word
 * and the span covers both.
 */
export const SHUBA_WORD_TIMINGS_MS: Readonly<Record<string, readonly [number, number]>> = {
'''

FOOTER = '''
/** The span of one marked word in its surah's recording, or null when it is not marked. */
export function shubaWordSpan(
  surahNumber: number,
  ayahNumber: number,
  position: number,
): readonly [number, number] | null {
  return SHUBA_WORD_TIMINGS_MS[`${surahNumber}:${ayahNumber}:${position}`] ?? null;
}
'''

if __name__ == '__main__':
    sys.exit(main())
