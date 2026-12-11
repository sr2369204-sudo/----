"""Check that every printed row on a page was parsed, and that it got placed.

Each row of the book's table is anchored by the printed ayah number in the outer
margin. For every page this counts those numbers and compares the count with the
rows that came out of it. A page where the counts differ lost or invented a row.

It also lists the rows that never resolved to a surah:ayah. Those are not
automatically wrong - the book prints a wrong number on some rows, and a few
rows have no glyph that resolves - but every one of them has to be placed by
hand in the OV table at the top of make_dataset.py, so they must be zero or
accounted for before the dataset is rebuilt.

    python3 check_row_counts.py rows_*.json          # the parsed chunks
    python3 check_row_counts.py book_rows_p31-79.json  # after assemble_rows.py
"""
import collections, json, re, sys
from bookparse import AR, bbox_words

FIRST, LAST = 31, 79  # the words section of the book


def anchors(page):
    """The printed ayah numbers in the margin, in the parser's row order."""
    out = []
    for x0, y0, x1, y1, text in bbox_words(page):
        number = text.translate(AR).strip()
        if x0 > 440 and re.fullmatch(r'\d{1,3}', number) and 130 < y0 < 760:
            out.append(((y0 + y1) / 2, int(number)))
    return [number for _, number in sorted(out)]


def main(paths):
    rows = []
    for path in paths:
        rows += json.load(open(path, encoding='utf-8'))
    rows = [row for row in rows if FIRST <= row['page'] <= LAST]
    by_page = collections.defaultdict(list)
    for row in rows:
        by_page[row['page']].append(row)

    mismatched = 0
    for page in range(FIRST, LAST + 1):
        printed = anchors(page)
        got = by_page.get(page, [])
        if len(printed) != len(got):
            mismatched += 1
            print(f'page {page}: {len(printed)} printed numbers, {len(got)} rows parsed')

    print(f'{LAST - FIRST + 1} pages, {len(rows)} rows, {mismatched} page(s) with a count mismatch')
    if any('surah' in row for row in rows):
        unplaced = [row for row in rows if not row.get('surah')]
        print(f'{len(unplaced)} row(s) not placed in a surah:')
        for row in unplaced:
            print(f'  page {row["page"]}, printed ayah {row["ayah"]}: {row["ruling"]}')
    else:
        print('parsed chunks: no surah yet, run assemble_rows.py before checking placement')
    if any(not anchors(page) for page in range(FIRST, LAST + 1)):
        print('pages with no printed row at all:',
              [page for page in range(FIRST, LAST + 1) if not anchors(page)])


if __name__ == '__main__':
    main(sys.argv[1:])
