import type { Highlight } from '../../annotations/types';
import type { MushafPage } from '../../quran/types';

/**
 * Page metrics shared by the WebView document and its tests.
 *
 * The document interpolates these numbers into its CSS and its fit script, and
 * `computeMushafPageLayout` below mirrors that script's arithmetic, so the
 * no-overlap invariants can be proved in a unit test instead of only on a
 * phone. Keep the two in step: a change here must land in the fit script too.
 *
 * Chrome is everything on the fitted page that is not a text row: the page
 * padding (4px top and bottom), the header (17px plus its 1px margin) and the
 * footer (18px plus its 1px margin). The scrolled page pads differently
 * (10px top, 24px bottom) around the same header and footer.
 */
export const MUSHAF_PAGE_CHROME_HEIGHT = 45;
export const MUSHAF_SCROLL_PAGE_CHROME_HEIGHT = 71;
/** CSS line-height of a text row, as a multiple of the font size. */
export const MUSHAF_LINE_HEIGHT_RATIO = 1.2;
/**
 * Smallest row the scrolled page may give a line, as a multiple of the font
 * size. A row shorter than the line box lets one line's vowels paint over the
 * next, so this never drops below the line-height ratio.
 */
export const MUSHAF_SAFE_ROW_FONT_RATIO = 1.2;
/** Air kept above and below the tallest line's ink inside its row. */
export const MUSHAF_LINE_AIR_RATIO = 1.06;
/**
 * Ink height assumed when the loaded font cannot be measured, as a multiple
 * of the font size. Deliberately taller than the line box: an unmeasured page
 * shrinks a little instead of overlapping.
 */
export const MUSHAF_FALLBACK_INK_RATIO = 1.05;
/** Row height used when ink cannot be measured at all in scroll mode. */
export const MUSHAF_FALLBACK_ROW_FONT_RATIO = 1.6;
/** The fitted font never grows past this multiple of its row height. */
export const MUSHAF_MAX_FONT_ROW_RATIO = 1.02;
/** The font never grows past this share of the page width. */
export const MUSHAF_MAX_FONT_WIDTH_RATIO = 0.17;

export type MushafPageLayoutInput = {
  /** Width of the page box the text column is laid out in, in CSS pixels. */
  pageWidth: number;
  /** Height of that box. In scroll mode this is the viewport, not the page. */
  pageHeight: number;
  /** Printed rows on the page (15 for a full page). */
  lineCount: number;
  /**
   * Font size at which the widest printed line exactly fills the column,
   * measured from the loaded font. This is the size the page wants; the caps
   * below are what keep it from overlapping on a short screen.
   */
  widthFitFontSize: number;
  /** Sideways: the page runs taller than the screen and scrolls. */
  scrollMode: boolean;
  /**
   * Tallest line's ink height as a multiple of the font size, measured from
   * the loaded page font, or null when it could not be measured.
   */
  inkRatio: number | null;
};

export type MushafPageLayout = {
  fontSize: number;
  /** Height of one printed row. */
  rowHeight: number;
  /** CSS line-height of a row: always the safe ratio times the font size. */
  lineHeight: number;
  /** Height of the text grid: every row, no chrome. */
  contentHeight: number;
  /** Height of the whole page including chrome. */
  totalHeight: number;
};

/**
 * The page metrics for one box size, recomputed from that box alone.
 *
 * Nothing is carried over from a previous size: after a rotation the caller
 * passes the new width and height and gets metrics for the new shape, which is
 * what keeps a landscape page from keeping portrait rows (or the reverse).
 *
 * Fitted (portrait) mode divides the height left after chrome between the
 * rows and caps the font so the tallest line's ink, plus air, fits its row:
 * on a short screen the font shrinks instead of the lines touching. Scroll
 * (landscape) mode lets the width set the font and derives the row from it,
 * never shorter than the safe ratio, so the page grows taller and scrolls
 * rather than squeezing its lines together.
 */
export function computeMushafPageLayout(input: MushafPageLayoutInput): MushafPageLayout {
  const lineCount = Math.max(1, Math.floor(input.lineCount) || 1);
  const pageWidth = Math.max(0, input.pageWidth || 0);
  const inkRatio =
    input.inkRatio !== null && Number.isFinite(input.inkRatio) && input.inkRatio > 0
      ? input.inkRatio
      : null;
  const widthCap = pageWidth * MUSHAF_MAX_FONT_WIDTH_RATIO;
  const wanted = Math.max(0, input.widthFitFontSize || 0);

  if (input.scrollMode) {
    const fontSize = Math.min(wanted, widthCap);
    const inkRow =
      inkRatio === null
        ? fontSize * MUSHAF_FALLBACK_ROW_FONT_RATIO
        : fontSize * inkRatio * MUSHAF_LINE_AIR_RATIO;
    const rowHeight = Math.max(fontSize * MUSHAF_SAFE_ROW_FONT_RATIO, inkRow);
    const contentHeight = rowHeight * lineCount;
    return {
      fontSize,
      rowHeight,
      lineHeight: fontSize * MUSHAF_LINE_HEIGHT_RATIO,
      contentHeight,
      totalHeight: contentHeight + MUSHAF_SCROLL_PAGE_CHROME_HEIGHT,
    };
  }

  const contentHeight = Math.max(0, (input.pageHeight || 0) - MUSHAF_PAGE_CHROME_HEIGHT);
  const rowHeight = contentHeight / lineCount;
  const heightCap = Math.min(
    rowHeight * MUSHAF_MAX_FONT_ROW_RATIO,
    rowHeight / ((inkRatio ?? MUSHAF_FALLBACK_INK_RATIO) * MUSHAF_LINE_AIR_RATIO),
  );
  const fontSize = Math.min(wanted, widthCap, heightCap);
  return {
    fontSize,
    rowHeight,
    lineHeight: fontSize * MUSHAF_LINE_HEIGHT_RATIO,
    contentHeight,
    totalHeight: contentHeight + MUSHAF_PAGE_CHROME_HEIGHT,
  };
}

/** Returns both readings of a word whose letters differ, or null when they match. */
export type ShubaDiffLookup = (
  surahNumber: number,
  ayahNumber: number,
  position: number,
) => readonly [string, string, string] | null;

/**
 * Builds the Mushaf line rows for one page.
 *
 * The source already carries the printed line division (`line_number` per word),
 * so every row is placed at its own source line through an explicit `grid-row`.
 * The markup never re-flows or re-wraps the text: a line keeps exactly the words
 * the printed Mushaf assigns to it, in source order, which is what keeps the
 * margins and the per-line width identical to the printed page.
 */
export function renderMushafLinesHtml(
  page: MushafPage,
  rowOffset = 0,
  nameArtSurahs: ReadonlySet<number> = new Set(),
  shubaDiff?: ShubaDiffLookup,
): string {
  const sourceLineNumbers = new Set(page.lines.map((line) => line.lineNumber));
  const lineByNumber = new Map(page.lines.map((line) => [line.lineNumber, line]));
  // First printed word of each surah that starts on this page, found in one
  // pass instead of flattening every line again per surah start.
  const firstWordBySurah = new Map<number, (typeof page.lines)[number]['words'][number]>();
  for (const line of page.lines) {
    for (const word of line.words) {
      if (word.ayahNumber === 1 && word.charType === 'word' && !firstWordBySurah.has(word.surahNumber)) {
        firstWordBySurah.set(word.surahNumber, word);
      }
    }
  }
  const surahTitles: Record<number, string> = {};
  const basmalas: Record<number, string> = {};

  for (const ayah of page.ayahs) {
    if (ayah.ayahNumber !== 1) continue;
    const firstWord = firstWordBySurah.get(ayah.surahNumber);
    if (!firstWord) continue;
    const surah = page.surahs.find((item) => item.surahNumber === ayah.surahNumber);
    const surahName = surah ? surah.nameArabic : '';
    const titleRow =
      firstWord.surahNumber === 1 || firstWord.surahNumber === 9
        ? firstWord.lineNumber - 1
        : firstWord.lineNumber - 2;
    const basmalaRow = firstWord.lineNumber - 1;

    if (titleRow >= 1 && !sourceLineNumbers.has(titleRow)) {
      surahTitles[titleRow] = `
        <div class="surah-title" style="grid-row: ${titleRow + rowOffset};" aria-label="سورة ${escapeHtml(surahName)}">
          <div class="surah-title-container">
            <div class="st-art"></div>
            <div class="st-med st-start">
              <span class="st-label">آياتها</span>
              <span class="st-value">${toArabicNumberString(surah?.ayahCount ?? 0)}</span>
            </div>
            <span class="st-name">${
              nameArtSurahs.has(ayah.surahNumber)
                ? `<svg class="st-glyph" role="img" aria-hidden="true"><use href="#sn-${ayah.surahNumber}"></use></svg>`
                : `سورة ${escapeHtml(surahName)}`
            }</span>
            <div class="st-med st-end">
              <span class="st-label">ترتيبها</span>
              <span class="st-value">${toArabicNumberString(surah?.surahNumber ?? 0)}</span>
            </div>
          </div>
        </div>`;
    }

    if (
      firstWord.surahNumber !== 9 &&
      firstWord.surahNumber !== 1 &&
      basmalaRow >= 1 &&
      !sourceLineNumbers.has(basmalaRow) &&
      Array.isArray(page.basmalaWords) &&
      page.basmalaWords.length > 0
    ) {
      const basmalaWordsHtml = page.basmalaWords
        .map(
          (word) =>
            `<span class="basmala-word" aria-label="${escapeHtml(word.textUthmani)}">${word.codeV2}</span>`,
        )
        .join(' ');
      basmalas[basmalaRow] = `
        <div class="opening-basmala" style="grid-row: ${basmalaRow + rowOffset};">
          <span class="line-inner">${basmalaWordsHtml}</span>
        </div>`;
    }
  }

  const renderedRows: string[] = [];
  const maxLine = Math.max(...page.lines.map((l) => l.lineNumber), 15);

  for (let r = 1; r <= maxLine; r++) {
    if (surahTitles[r]) {
      renderedRows.push(surahTitles[r]);
    }
    if (basmalas[r]) {
      renderedRows.push(basmalas[r]);
    }

    const line = lineByNumber.get(r);
    if (!line) continue;

    const wordsHtml = line.words
      .map((word) => {
        if (word.charType === 'word') {
          const rubClass = word.textUthmani.includes('\u06de') ? ' rub-marker' : '';
          // A word the Shuba mushaf writes with different letters carries both
          // readings, so the page can mark it and answer a tap without going
          // back to the host for the text.
          const diff = shubaDiff?.(word.surahNumber, word.ayahNumber, word.position) ?? null;
          const diffAttrs = diff
            ? ` data-pos="${word.position}" data-hafs="${escapeHtml(diff[0])}" data-shuba="${escapeHtml(diff[1])}" data-shuba-kind="${escapeHtml(diff[2])}"`
            : '';
          return `<button type="button" class="word${rubClass}" data-surah="${word.surahNumber}" data-ayah="${word.ayahNumber}" id="word-${word.id}" data-kind="word" data-word-id="${word.id}"${diffAttrs} aria-label="${escapeHtml(word.textUthmani)}، كلمة ${word.position} من الآية ${word.ayahNumber}">${word.codeV2}</button>`;
        } else {
          const markerId = `ayah-${word.surahNumber}-${word.ayahNumber}`;
          return `<button type="button" class="ayah-marker" id="${markerId}" data-surah="${word.surahNumber}" data-ayah="${word.ayahNumber}" data-kind="ayah" aria-label="إجراءات الآية ${word.ayahNumber}">${word.codeV2}</button>`;
        }
      })
      .join(' ');

    renderedRows.push(
      `<div class="line" style="grid-row: ${line.lineNumber + rowOffset};" aria-label="السطر ${line.lineNumber}"><span class="line-inner">${wordsHtml}</span></div>`,
    );
  }

  return renderedRows.join('\n');
}

/** Centers a short page by shifting its source rows without collapsing the grid. */
export function getMushafPageCenteringOffset(page: MushafPage, totalRows: number): number {
  const sourceRows = page.lines.map((line) => line.lineNumber);
  const occupiedRows = new Set(sourceRows);
  const sourceLineNumbers = new Set(sourceRows);

  for (const ayah of page.ayahs) {
    if (ayah.ayahNumber !== 1) continue;
    const firstWord = page.lines
      .flatMap((line) => line.words)
      .find(
        (word) =>
          word.surahNumber === ayah.surahNumber &&
          word.ayahNumber === 1 &&
          word.charType === 'word',
      );
    if (!firstWord) continue;

    const titleRow =
      firstWord.surahNumber === 1 || firstWord.surahNumber === 9
        ? firstWord.lineNumber - 1
        : firstWord.lineNumber - 2;
    if (titleRow >= 1 && !sourceLineNumbers.has(titleRow)) occupiedRows.add(titleRow);

    const basmalaRow = firstWord.lineNumber - 1;
    if (
      firstWord.surahNumber !== 9 &&
      firstWord.surahNumber !== 1 &&
      basmalaRow >= 1 &&
      !sourceLineNumbers.has(basmalaRow) &&
      page.basmalaWords?.length
    ) {
      occupiedRows.add(basmalaRow);
    }
  }

  if (occupiedRows.size === 0) return 0;
  const firstRow = Math.min(...occupiedRows);
  const lastRow = Math.max(...occupiedRows);
  const occupiedHeight = lastRow - firstRow + 1;
  // The source can place a short page at the bottom of the grid (rows 8 to 15),
  // so the shift may be negative: it moves the block up to the middle as well.
  return Math.floor((totalRows - occupiedHeight) / 2) - (firstRow - 1);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function toArabicNumberString(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

export type HighlightElement = { bg: string; marker?: string; ayahBg?: string };

/** Highlight payload for one rendered element, keyed by its document id. */
export type HighlightElementMap = Record<string, HighlightElement>;

/**
 * Resolves saved highlights to the ids of the rendered page elements.
 *
 * The result is applied to the live document at runtime instead of being baked
 * into the markup, so a page that was pre-rendered as a neighbour keeps an
 * identical document once it becomes the current page.
 */
export function buildHighlightElements(
  page: MushafPage,
  highlights: Highlight[],
): HighlightElementMap {
  const elements: HighlightElementMap = {};
  // Indexed once by ayah (order preserved, so first-match wins exactly as a
  // scan of the whole list did): a page dense with saved highlights used to
  // rescan every highlight for every word on it.
  const highlightsByAyah = new Map<string, Highlight[]>();
  for (const highlight of highlights) {
    const key = `${highlight.target.surahNumber}:${highlight.target.ayahNumber}`;
    const bucket = highlightsByAyah.get(key);
    if (bucket) {
      bucket.push(highlight);
    } else {
      highlightsByAyah.set(key, [highlight]);
    }
  }
  for (const ayah of page.ayahs) {
    const ayahHighlights =
      highlightsByAyah.get(`${ayah.surahNumber}:${ayah.ayahNumber}`) ?? [];
    const ayahHighlight = ayahHighlights.find(
      (highlight) => highlight.target.type === 'ayah',
    );
    const wordIndexById = new Map(ayah.words.map((word, index) => [word.id, index]));

    for (const [wordIndex, word] of ayah.words.entries()) {
      const wordHighlight = ayahHighlights.find((item) => {
        const target = item.target;
        if (target.type === 'word') {
          return target.wordId === word.id;
        }
        if (target.type === 'range') {
          const start = wordIndexById.get(target.startWordId) ?? -1;
          const end = wordIndexById.get(target.endWordId) ?? -1;
          return start >= 0 && end >= start && wordIndex >= start && wordIndex <= end;
        }
        return false;
      });

      const element: HighlightElement = { bg: '' };
      if (ayahHighlight) {
        element.bg = toRgba(ayahHighlight.color, ayahHighlight.opacity * 0.55);
      }
      if (wordHighlight) {
        element.marker = toRgba(wordHighlight.color, wordHighlight.opacity);
      }
      if (element.bg || element.marker) {
        elements[`word-${word.id}`] = element;
      }
    }

    if (ayahHighlight) {
      elements[`ayah-${ayah.surahNumber}-${ayah.ayahNumber}`] = {
        bg: toRgba(ayahHighlight.color, ayahHighlight.opacity * 0.4),
        ayahBg: toRgba(ayahHighlight.color, ayahHighlight.opacity * 0.68),
      };
    }
  }
  return elements;
}

function toRgba(color: string, opacity: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    return 'transparent';
  }
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, opacity))})`;
}

/**
 * Removes block comments from a built page document before it is handed to
 * a WebView. The document template carries ~13 KB of explanatory comments
 * (a fifth of its ~61 KB) that every mounted page would otherwise parse
 * again on a mid-range phone; stripping them in JS costs ~0.05 ms. Safe
 * here because nothing else in the document can contain a comment opener:
 * the Quran glyphs are private-use characters, and every embedded asset
 * (fonts, header art) is base64, whose alphabet has no asterisk.
 */
export function stripMushafHtmlComments(html: string): string {
  return html.replace(/\/\*[\s\S]*?\*\//g, '');
}
