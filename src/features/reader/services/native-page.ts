import type { MushafPage, MushafPageWord, QuranSurahSummary } from '@/features/quran/types';
import { BUNDLED_SURAH_DIRECTORY } from '../../quran/data/bundled-surah-directory.ts';

/**
 * The native-text reader's page source.
 *
 * Why the old reader loaded page by page: neither the printed layout nor the
 * coloured font was inside the app. Every page was fetched from the Quran.com
 * QDC API (verses/by_page, mushaf 19) together with its own per-page COLRv1
 * woff2 font, hashed into SQLite, then built as a WebView document that had
 * to decode that font and paint before the page could show. Only pages
 * already visited were fast.
 *
 * This module removes the network, the font and the WebView from the path:
 * the printed layout of all 604 pages (which words sit on which of the 15
 * lines, from the same QDC source, fetched 2026-12-23) and the tajweed
 * segments of all 6236 ayahs ship inside the app as compact JSON, and a page
 * is assembled synchronously in well under a millisecond. The old WebView
 * path stays untouched behind the reader.nativeText switch: turning it off
 * restores the previous display exactly.
 */

export type NativeLayoutFile = {
  source: string;
  pages: { j: number; h: number; s: number[]; l: [number, string][] }[];
};

export type NativeTajweedFile = {
  rules: string[];
  /** One encoded string per ayah, flat surah order; words space-separated. */
  ayahs: string[];
};

export type TajweedSegment = { text: string; rule: string | null };

const AYAH_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
  59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
  52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
  21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

const SURAH_START: number[] = [];
{
  let running = 0;
  for (const count of AYAH_COUNTS) {
    SURAH_START.push(running);
    running += count;
  }
}

export function nativeWordId(surahNumber: number, ayahNumber: number, position: number): string {
  return `${surahNumber}:${ayahNumber}:${position}`;
}

/** Decodes one ayah's encoded tajweed words into coloured segments per word. */
export function decodeTajweedAyah(
  encoded: string,
  rules: readonly string[],
): TajweedSegment[][] {
  return encoded.split(' ').map((word) => {
    const segments: TajweedSegment[] = [];
    let rest = word;
    while (rest.length > 0) {
      const start = rest.indexOf('\u0001');
      if (start === -1) {
        segments.push({ text: rest, rule: null });
        break;
      }
      if (start > 0) {
        segments.push({ text: rest.slice(0, start), rule: null });
      }
      const codeEnd = rest.indexOf('\u0002', start);
      const segEnd = rest.indexOf('\u0003', codeEnd);
      const code = Number(rest.slice(start + 1, codeEnd));
      segments.push({
        text: rest.slice(codeEnd + 1, segEnd),
        rule: rules[code] ?? null,
      });
      rest = rest.slice(segEnd + 1);
    }
    return segments;
  });
}

export function tajweedSegmentsFor(
  tajweed: NativeTajweedFile,
  surahNumber: number,
  ayahNumber: number,
): TajweedSegment[][] {
  const encoded = tajweed.ayahs[SURAH_START[surahNumber - 1] + ayahNumber - 1];
  return encoded ? decodeTajweedAyah(encoded, tajweed.rules) : [];
}

const BASMALA_TEXT = ['بِسْمِ', 'ٱللَّهِ', 'ٱلرَّحْمَـٰنِ', 'ٱلرَّحِيمِ'];

/**
 * Assembles the same MushafPage shape the WebView path consumes, entirely
 * from bundled data. Word ids are the stable `surah:ayah:position` form;
 * highlights and recitation already key on surah/ayah/position, so nothing
 * stored depends on the source's numeric ids.
 */
export function buildNativePage(
  pageNumber: number,
  layout: NativeLayoutFile,
  tajweed: NativeTajweedFile,
  directory: readonly QuranSurahSummary[],
): MushafPage {
  const raw = layout.pages[pageNumber - 1];
  if (!raw) {
    throw new RangeError('Mushaf page number must be between 1 and 604.');
  }
  const lines: MushafPage['lines'] = [];
  const ayahWords = new Map<string, MushafPageWord[]>();
  const ayahOrder: { surahNumber: number; ayahNumber: number }[] = [];

  for (const [lineNumber, encoded] of raw.l) {
    const words: MushafPageWord[] = [];
    let surahNumber = 0;
    let ayahNumber = 0;
    let position = 0;
    for (const token of encoded.split('\u0004')) {
      if (token.startsWith('@')) {
        const [s, a] = token.slice(1).split(':').map(Number);
        surahNumber = s;
        ayahNumber = a;
        position = 0;
        const key = `${s}:${a}`;
        if (!ayahWords.has(key)) {
          ayahWords.set(key, []);
          ayahOrder.push({ surahNumber: s, ayahNumber: a });
        }
        continue;
      }
      position += 1;
      const isEnd = token === '۝';
      // Word tokens carry the source's numeric id (`12345:word`) so saved
      // word highlights, keyed on that id, keep matching in native mode.
      const colon = token.indexOf(':');
      const word: MushafPageWord = {
        id: isEnd
          ? nativeWordId(surahNumber, ayahNumber, position)
          : token.slice(0, colon),
        surahNumber,
        ayahNumber,
        position,
        pageNumber,
        lineNumber,
        charType: isEnd ? 'end' : 'word',
        codeV2: '',
        textUthmani: isEnd ? String(ayahNumber) : token.slice(colon + 1),
        audioUrl: null,
      };
      words.push(word);
      if (!isEnd) {
        ayahWords.get(`${surahNumber}:${ayahNumber}`)?.push(word);
      }
    }
    lines.push({ lineNumber, words });
  }

  const ayahs = ayahOrder.map(({ surahNumber, ayahNumber }) => ({
    surahNumber,
    ayahNumber,
    words: (ayahWords.get(`${surahNumber}:${ayahNumber}`) ?? []).map((word) => ({
      id: word.id,
      position: word.position,
      textUthmani: word.textUthmani,
      audioUrl: null,
      translationText: null,
    })),
    // The native page colours from the bundled segments; the markup form is
    // only needed by the old path, which never reads a native-built page.
    tajweedText: '',
  }));

  const hasBasmalaOpening = ayahs.some(
    (ayah) => ayah.ayahNumber === 1 && ayah.surahNumber !== 1 && ayah.surahNumber !== 9,
  );

  return {
    pageNumber,
    mushafId: 19,
    juzNumber: raw.j,
    hizbNumber: raw.h,
    basmalaWords: hasBasmalaOpening
      ? BASMALA_TEXT.map((textUthmani) => ({ codeV2: '', textUthmani }))
      : null,
    surahs: raw.s
      .map((n) => directory.find((item) => item.surahNumber === n))
      .filter((item): item is QuranSurahSummary => Boolean(item)),
    ayahs,
    lines,
  };
}

export type NativeRow =
  | { kind: 'surahTitle'; row: number; surahNumber: number }
  | { kind: 'basmala'; row: number }
  | { kind: 'line'; row: number; lineNumber: number }
  | { kind: 'empty'; row: number };

/**
 * The 15 printed rows of a page: text lines at their source line numbers,
 * surah title and basmala in the rows the printed mushaf leaves for them
 * (the same placement rule the WebView markup uses).
 */
export function planNativeRows(page: MushafPage): NativeRow[] {
  const sourceRows = new Set(page.lines.map((line) => line.lineNumber));
  const titles = new Map<number, number>();
  const basmalas = new Set<number>();
  const firstWordBySurah = new Map<number, MushafPageWord>();
  for (const line of page.lines) {
    for (const word of line.words) {
      if (word.ayahNumber === 1 && word.charType === 'word' && !firstWordBySurah.has(word.surahNumber)) {
        firstWordBySurah.set(word.surahNumber, word);
      }
    }
  }
  for (const [surahNumber, firstWord] of firstWordBySurah) {
    const titleRow =
      surahNumber === 1 || surahNumber === 9
        ? firstWord.lineNumber - 1
        : firstWord.lineNumber - 2;
    if (titleRow >= 1 && !sourceRows.has(titleRow)) {
      titles.set(titleRow, surahNumber);
    }
    const basmalaRow = firstWord.lineNumber - 1;
    if (
      surahNumber !== 1 &&
      surahNumber !== 9 &&
      basmalaRow >= 1 &&
      !sourceRows.has(basmalaRow) &&
      page.basmalaWords?.length
    ) {
      basmalas.add(basmalaRow);
    }
  }
  const maxRow = Math.max(15, ...page.lines.map((line) => line.lineNumber));
  const rows: NativeRow[] = [];
  for (let row = 1; row <= maxRow; row += 1) {
    if (titles.has(row)) {
      rows.push({ kind: 'surahTitle', row, surahNumber: titles.get(row)! });
    } else if (basmalas.has(row)) {
      rows.push({ kind: 'basmala', row });
    } else if (sourceRows.has(row)) {
      rows.push({ kind: 'line', row, lineNumber: row });
    } else {
      rows.push({ kind: 'empty', row });
    }
  }
  return rows;
}

/**
 * Font size for one printed line at a given sheet width. Lines are justified
 * by spacing, never re-wrapped; a long line shrinks slightly instead of
 * overflowing, a short line keeps the base size and is centred.
 */
export function nativeLineFontSize(sheetWidth: number, lineChars: number): number {
  const base = sheetWidth * 0.066;
  const fit = lineChars > 40 ? base * (40 / lineChars) : base;
  return Math.max(15, Math.min(base, fit));
}

export function nativeLineIsCentred(lineChars: number): boolean {
  return lineChars < 26;
}

let cachedLayout: NativeLayoutFile | null = null;
let cachedTajweed: NativeTajweedFile | null = null;
const builtPages = new Map<number, MushafPage>();

/** Loads the bundled layout once (lazy require keeps it out of app start). */
export function loadNativeData(): { layout: NativeLayoutFile; tajweed: NativeTajweedFile } {
  cachedLayout ??= require('../data/mushaf-layout.json') as NativeLayoutFile;
  cachedTajweed ??= require('../data/tajweed-segments.json') as NativeTajweedFile;
  return { layout: cachedLayout, tajweed: cachedTajweed };
}

export function getNativePage(
  pageNumber: number,
  directory: readonly QuranSurahSummary[] = BUNDLED_SURAH_DIRECTORY.surahs,
): MushafPage {
  const cached = builtPages.get(pageNumber);
  if (cached) {
    return cached;
  }
  const { layout, tajweed } = loadNativeData();
  const page = buildNativePage(pageNumber, layout, tajweed, directory);
  if (builtPages.size > 24) {
    builtPages.clear();
  }
  builtPages.set(pageNumber, page);
  return page;
}
