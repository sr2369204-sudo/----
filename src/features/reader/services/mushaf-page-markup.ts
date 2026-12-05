import type { Highlight } from '../../annotations/types';
import type { MushafPage } from '../../quran/types';

/**
 * Builds the Mushaf line rows for one page.
 *
 * The source already carries the printed line division (`line_number` per word),
 * so every row is placed at its own source line through an explicit `grid-row`.
 * The markup never re-flows or re-wraps the text: a line keeps exactly the words
 * the printed Mushaf assigns to it, in source order, which is what keeps the
 * margins and the per-line width identical to the printed page.
 */
/**
 * The style the live recitation adds to the page: a word's visibility and its
 * colour, and nothing else.
 *
 * Nothing here can move the page - no font, size, weight, spacing, padding,
 * margin, border or background - so a page with every word hidden is laid out
 * exactly like a page with every word shown. Hidden means `opacity: 0`, not
 * `display: none`: each line keeps its words in place, so nothing reflows and
 * the mushaf does not jump when the first word appears.
 *
 * While the session runs:
 *   correct   fades in, in green, and stays;
 *   wrong     shakes once in red and fades back out - he sees that it was wrong
 *             without being handed the answer;
 *   uncertain nothing at all: a word we are not sure about is not accused.
 */
export function recitationStateCss(isDark: boolean): string {
  const matched = isDark ? '#5FD0A8' : '#0E7A57';
  const differs = isDark ? '#FF8A80' : '#B3261E';
  return `
.word { transition: opacity 220ms ease, color 220ms ease; }
body.tasmi3-listening .word { opacity: 0; }
body.tasmi3-listening .word.recitation-ok {
  opacity: 1;
  color: ${matched};
  animation: tasmi3-reveal 280ms ease-out;
}
body.tasmi3-listening .word.recitation-wrong {
  color: ${differs};
  animation: tasmi3-wrong 1200ms ease-out;
}
@keyframes tasmi3-reveal {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes tasmi3-wrong {
  0% { opacity: 0; }
  15% { opacity: 1; }
  30% { transform: translateX(-2px); }
  45% { transform: translateX(2px); }
  60% { transform: translateX(-1px); }
  75% { opacity: 1; transform: none; }
  100% { opacity: 0; }
}
`;
}

/**
 * The page function that drives the words of a live recitation, as source.
 *
 * It is kept here rather than inside the page template so it can be run and
 * tested without a WebView. It only adds and removes classes on the word
 * buttons that already exist: the page's markup is never rewritten, and an
 * empty list plus a false listening flag is how every word goes back to normal.
 */
export function recitationStatesJs(): string {
  return `var recitationWords = null;
var recitationApplied = new Map();
function recitationPart(element, name) {
  if (element.getAttribute) return element.getAttribute("data-" + name);
  return element.dataset ? element.dataset[name] : "";
}
function recitationWordMap() {
  if (recitationWords && recitationWords.size > 0) return recitationWords;
  var map = new Map();
  var words = document.querySelectorAll('[data-kind="word"]');
  for (var i = 0; i < words.length; i++) {
    var element = words[i];
    map.set(
      recitationPart(element, "surah") + ":" + recitationPart(element, "ayah") + ":" + recitationPart(element, "position"),
      element,
    );
  }
  recitationWords = map;
  return map;
}
function recitationPaint(key, state) {
  var element = recitationWordMap().get(key);
  if (!element) return;
  var want = state === "wrong" ? "recitation-wrong" : "recitation-ok";
  var unwanted = state === "wrong" ? "recitation-ok" : "recitation-wrong";
  if (element.classList.contains(want) && !element.classList.contains(unwanted)) return;
  if (element.classList.contains(unwanted)) element.classList.remove(unwanted);
  element.classList.add(want);
}
function setRecitationListening(listening) {
  document.body.classList.toggle("tasmi3-listening", Boolean(listening));
  if (!listening) {
    recitationApplied.forEach(function (state, key) {
      var element = recitationWordMap().get(key);
      if (!element) return;
      if (element.classList.contains("recitation-ok")) element.classList.remove("recitation-ok");
      if (element.classList.contains("recitation-wrong")) element.classList.remove("recitation-wrong");
    });
    recitationApplied = new Map();
    recitationWords = null;
  }
}
// The app hands over the whole set on every update, several times a second.
// Only the words whose mark differs are touched: a word that is already right
// keeps its class, so its reveal does not play again, and the page does not
// blink. A word that has left the set goes back to how the page draws it.
function setRecitationStates(entries) {
  if (!Array.isArray(entries)) entries = [];
  var next = new Map();
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var key = entry[0] + ":" + entry[1] + ":" + entry[2];
    var state = entry[3] ? "wrong" : "ok";
    next.set(key, state);
    if (recitationApplied.get(key) === state) continue;
    recitationPaint(key, state);
  }
  recitationApplied.forEach(function (state, key) {
    if (next.has(key)) return;
    var element = recitationWordMap().get(key);
    if (!element) return;
    if (element.classList.contains("recitation-ok")) element.classList.remove("recitation-ok");
    if (element.classList.contains("recitation-wrong")) element.classList.remove("recitation-wrong");
  });
  recitationApplied = next;
}
window.setRecitationListening = setRecitationListening;
window.setRecitationStates = setRecitationStates;`;
}

export function renderMushafLinesHtml(
  page: MushafPage,
  rowOffset = 0,
  nameArtSurahs: ReadonlySet<number> = new Set(),
): string {
  const sourceLineNumbers = new Set(page.lines.map((line) => line.lineNumber));
  const surahTitles: Record<number, string> = {};
  const basmalas: Record<number, string> = {};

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

    const line = page.lines.find((l) => l.lineNumber === r);
    if (!line) continue;

    const wordsHtml = line.words
      .map((word) => {
        if (word.charType === 'word') {
          const rubClass = word.textUthmani.includes('\u06de') ? ' rub-marker' : '';
          return `<button type="button" class="word${rubClass}" data-surah="${word.surahNumber}" data-ayah="${word.ayahNumber}" id="word-${word.id}" data-kind="word" data-word-id="${word.id}" data-position="${word.position}" aria-label="${escapeHtml(word.textUthmani)}، كلمة ${word.position} من الآية ${word.ayahNumber}">${word.codeV2}</button>`;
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
  for (const ayah of page.ayahs) {
    const ayahHighlight = highlights.find(
      (highlight) =>
        highlight.target.type === 'ayah' &&
        highlight.target.surahNumber === ayah.surahNumber &&
        highlight.target.ayahNumber === ayah.ayahNumber,
    );

    for (const word of ayah.words) {
      const wordIndex = ayah.words.findIndex((item) => item.id === word.id);
      const wordHighlight = highlights.find((item) => {
        const target = item.target;
        if (
          target.surahNumber !== ayah.surahNumber ||
          target.ayahNumber !== ayah.ayahNumber
        ) {
          return false;
        }
        if (target.type === 'word') {
          return target.wordId === word.id;
        }
        if (target.type === 'range') {
          const start = ayah.words.findIndex((item) => item.id === target.startWordId);
          const end = ayah.words.findIndex((item) => item.id === target.endWordId);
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
