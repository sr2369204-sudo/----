# Shuba book extraction

Reads the words table of «أحسن صحبة في رواية الإمام شعبة» (توفيق إبراهيم ضمرة، عمّان 2007), pages 31-79, and writes the app's dataset: every word where the Shuba text differs from Hafs, with the book page it came from.

`book_rows_p31-79.json` is the parsed table: 610 rows, one per printed row, each with `page`, the printed `ayah`, the printed `ruling` line, and the words resolved to `surah` and word `pos`. The app dataset built from it (`assets/shuba/hafs-shuba-diff.json`, v3) is 625 words over 542 ayat, each with `p` = book page.

## What you need

- The book PDF, not in this repo: <https://d1.islamhouse.com/data/ar/ih_books/chain/ar_elqaraat/ar-rawaet-sho3ba-3n-3asem-new.pdf> (3.0 MB, 80 pages). Save it as `ih.pdf` in the work dir. PDF page number equals printed page number.
- Python 3 with `pymupdf` and `fonttools`, and poppler's `pdftotext` on the path.
- Network, for the Hafs word data (`api.quran.com`) and the QCF page fonts (`verses.quran.foundation`, cached in `orig/`).
- The Shuba text behind the `s` column is KFGQPC UthmanicShuba v2.0. It is not on `main`; take it from history:
  `git show 8ce3e27:assets/shuba/shuba-mushaf.json > shuba.json`

## Run

From one scratch dir holding these scripts, `ih.pdf`, `qwords.json` and `shuba.json`:

```bash
python3 fetch_qwords.py                  # -> qwords.json
python3 build_rows.py 31 36              # -> rows_31_36.json
python3 build_rows.py 37 44              # and 45 52, 53 60, 61 70, 71 79
python3 check_row_counts.py rows_*.json  # per-page row counts vs the printed numbers
python3 assemble_rows.py                 # -> final_rows.json (surah:ayah for every row)
python3 check_row_counts.py final_rows.json   # lists any row still not placed
python3 make_dataset.py                  # -> dataset_raw.json (marked words + flags)
python3 write_app_dataset.py dataset_raw.json out.json
diff out.json <repo>/assets/shuba/hafs-shuba-diff.json   # must be empty
```

Then re-run `scripts/build-shuba-word-timings.py` at the repo root: it keeps one timing per marked word, so the word set changed.

Run `build_rows.py` in chunks of about seven pages. The first run of a page downloads its QCF font, and a whole-book run takes longer than one command may run.

## Traps

**The unit bug: a glyph cell is not a word, and the PDF's codes are not Unicode.**

- The PDF embeds a subset QCF page font that renumbers its glyphs into low code points. The gap to the real Uthmani code point is not constant inside a page (code units are skipped), so `chr(0xFB30 + code)` or any single offset decodes some words wrong and never fails loudly. `calibrate_offsets.py` is the check that shows the offset is not constant. `glyphdecode.py` decodes by outline signature against the original QCF page font instead. Do not go back to arithmetic decoding.
- One printed word can be several glyph cells, and a cell can be a mark alone. Merge cells that resolve to the same Hafs word before matching the Hafs word list (`assemble_rows.py`), or every position in the row shifts.
- `get_texttrace` reports each glyph twice, type 0 and type 1 (fill and stroke, the bold effect). Take type 0 only.

**The row-count check.** A row is anchored by the printed ayah number in the outer margin (`x > 440`, `130 < y < 760`); everything between two anchors is one row. `check_row_counts.py` compares, per page, the number of printed numbers with the rows parsed, and lists the rows that never resolved to a surah:ayah. The committed run is 49 pages, 610 rows, 0 mismatches. Sort the anchors by vertical centre: pdftotext's word order is not the row order on pages 53 and 71.

**Pages that print no rows.** 29 surahs have no row anywhere: the page exists and the table area is empty. Most are the short surahs from 89 to 114, plus 32, 49, 60, 62, 64, 80, 84, 85 and 87. A page with zero anchors is not a failed extraction. Rows start at p.31 (pages 29-30 open the section) and p.80 is blank, so `assemble_rows.py` keeps 31-79 only.

**The printed ayah number can be wrong.** p.46 prints "2" on the row that is 18:1. Eight rows have no glyph that resolves to the printed number and are placed by their word text instead; they are the `OV` table at the top of `make_dataset.py`. After `assemble_rows.py`, `check_row_counts.py` lists exactly those eight, so a ninth means something changed.

**p.48** has the anchor for 19:95 but no text for that row in the PDF's text layer.

**One row can mark several words, one word several places.** `dataset_raw.json` carries the flags: 20 rows mark two places in the same ayah and 8 rows mark eight. The app dataset keeps only the words, so the flags exist nowhere else after this step.

**The book disagrees with itself.** Four marked words show no visible difference between Hafs and the Shuba text, and four rows have several words differing inside one cell. `make_dataset.py` prints those counts. Report them; do not pick a word to make it tidy.

## The rest of the book

p.5-28 hold the أصول rules (not extracted), p.19 lists words under the إمالة rule, p.29 holds تفردات. Same rules apply there: name the source and page, quote the rule's own words, never invent a scholar's wording.
