/**
 * Builds one page of the Shuba mushaf for the reader WebView.
 *
 * The KFGQPC Shuba dataset (assets/shuba/shuba-mushaf.json) carries the printed
 * page of every ayah and the first and last line it occupies, but not the line
 * each word sits on. This page therefore splits each ayah over its own printed
 * lines by measurement when the page loads: the words keep the printed order
 * and the printed line span, and only the break inside a multi-line ayah is
 * chosen here. Lines are then fitted to the column and justified exactly the
 * way the Hafs page justifies them.
 *
 * The page is drawn with the KFGQPC Shuba font, which is the font the dataset's
 * text is encoded for: the ayah marks are the font's own symbols and must not be
 * replaced.
 */

export type ShubaAyahRow = [
  sura: number,
  ayah: number,
  lineStart: number,
  lineEnd: number,
  text: string,
];

export type ShubaSurahOnPage = { n: number; name: string; count: number };

export type ShubaPageData = {
  n: number;
  j: number;
  s: ShubaSurahOnPage[];
  a: ShubaAyahRow[];
};

export type ShubaMushaf = { source: string; pages: ShubaPageData[] };

export type ShubaPageOptions = {
  page: ShubaPageData;
  /** `url()` target of the KFGQPC Shuba font: a data URI or a file:// address. */
  fontSrc: string;
  /** The printed surah-header art the Hafs pages already use. */
  surahArtUri: string;
  /** Optional calligraphic surah names, keyed by surah number, as inline SVG. */
  nameArtSvg?: Record<number, string>;
  isDark: boolean;
  /** Base text size in CSS pixels; the page shrinks or grows it to the column. */
  fontSize?: number;
  /** Line count of the printed page. Always 15 for this edition. */
  lineCount?: number;
};

const LINE_JUSTIFY_MIN_RATIO = 0.99;
/** Line box height as a multiple of the text size, close to the printed page. */
const ROW_HEIGHT_RATIO = 1.55;

/** Arabic-Indic digits, the same shape the Hafs page footer uses. */
export function toArabicDigits(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One printed line of the page: the words that belong on it, in order. */
type PageLine = { line: number; words: string[]; endsAyah: boolean };

/**
 * Groups the page's ayat into printed lines by word count.
 *
 * This is the first pass only: it gives the page something to lay out so the
 * font size can be measured. The in-page script then re-splits every ayah over
 * the same line span with real widths.
 */
function initialLines(page: ShubaPageData, lineCount: number): PageLine[] {
  const lines: PageLine[] = Array.from({ length: lineCount }, (_, index) => ({
    line: index + 1,
    words: [],
    endsAyah: false,
  }));
  for (const [, , lineStart, lineEnd, text] of page.a) {
    const words = text.split(/\s+/).filter((word) => word.length > 0);
    const span = Math.max(1, Math.min(lineEnd, lineCount) - lineStart + 1);
    const perLine = Math.ceil(words.length / span);
    for (let index = 0; index < words.length; index += 1) {
      const lineIndex = Math.min(span - 1, Math.floor(index / perLine));
      const line = lines[lineStart - 1 + lineIndex];
      if (!line) continue;
      line.words.push(words[index]);
    }
    const lastLine = lines[Math.min(lineEnd, lineCount) - 1];
    if (lastLine) lastLine.endsAyah = true;
  }
  return lines;
}

/** The words of one ayah, as spans the page script can move between lines. */
function renderAyahWords(row: ShubaAyahRow): string {
  const [sura, ayah, , , text] = row;
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  return words
    .map(
      (word, index) =>
        `<span class="word" data-sura="${sura}" data-ayah="${ayah}" data-index="${index}">${escapeHtml(word)}</span>`,
    )
    .join('');
}

export function buildShubaPageHtml(options: ShubaPageOptions): string {
  const { page, fontSrc, surahArtUri, nameArtSvg, isDark } = options;
  const lineCount = options.lineCount ?? 15;
  const baseFontSize = options.fontSize ?? 30;
  const lines = initialLines(page, lineCount);
  const surahName = page.s.length > 0 ? page.s[0].name : '';
  const headerSurah = surahName ? `سورة ${surahName}` : '';
  const headerJuz = `الجزء ${toArabicDigits(page.j)}`;

  // A surah that starts on this page: the print gives it a title row two lines
  // above its first ayah (one line above for Al-Fatiha) and a basmala row just
  // above it, except for At-Tawbah which has no basmala.
  const titleRows = new Map<number, ShubaSurahOnPage>();
  const basmalaRows = new Set<number>();
  for (const surah of page.s) {
    const first = page.a.find((row) => row[0] === surah.n);
    if (!first) continue;
    const titleRow = surah.n === 1 ? first[2] - 1 : first[2] - 2;
    if (titleRow >= 1) titleRows.set(titleRow, surah);
    if (surah.n !== 1 && surah.n !== 9 && first[2] - 1 >= 1) basmalaRows.add(first[2] - 1);
  }

  const rowsHtml = lines
    .map((line) => {
      const parts: string[] = [];
      const title = titleRows.get(line.line);
      if (title) {
        const art = nameArtSvg?.[title.n];
        parts.push(`
        <div class="surah-title" style="grid-row: ${line.line};" aria-label="سورة ${escapeHtml(title.name)}">
          <div class="surah-title-container">
            <div class="st-art"></div>
            <div class="st-med st-start"><span class="st-label">آياتها</span><span class="st-value">${toArabicDigits(title.count)}</span></div>
            <span class="st-name">${art ?? `سورة ${escapeHtml(title.name)}`}</span>
            <div class="st-med st-end"><span class="st-label">ترتيبها</span><span class="st-value">${toArabicDigits(title.n)}</span></div>
          </div>
        </div>`);
      }
      if (basmalaRows.has(line.line)) {
        parts.push(`
        <div class="opening-basmala" style="grid-row: ${line.line};" data-basmala="1">
          <span class="line-inner"></span>
        </div>`);
      }
      const wordsHtml = line.words.map((word) => `<span class="word">${escapeHtml(word)}</span>`).join(' ');
      parts.push(
        `<div class="line" style="grid-row: ${line.line};" data-line="${line.line}"><span class="line-inner">${wordsHtml}</span></div>`,
      );
      return parts.join('');
    })
    .join('\n');

  // The ayat as one block per ayah, so the page script can split them over
  // their printed lines with real widths before anything is shown.
  const ayahBlocks = page.a
    .map(
      (row) =>
        `<div class="ayah-source" data-sura="${row[0]}" data-ayah="${row[1]}" data-start="${row[2]}" data-end="${row[3]}">${renderAyahWords(row)}</div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
@font-face {
  font-family: "ShubaPage";
  src: url("${fontSrc}") format("truetype");
  font-display: block;
}
* { box-sizing: border-box; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }
body { position: relative; touch-action: manipulation; background: ${isDark ? '#191309' : '#fffdf7'}; }
.page {
  --quran-font-size: ${baseFontSize}px;
  position: absolute; left: 50%; top: 50%;
  display: flex; flex-direction: column;
  width: 100%; height: 100%; max-width: 640px; margin: 0; padding: 4px 6px;
  transform: translate(-50%, -50%);
  container-type: size;
  color: ${isDark ? '#f2ead8' : '#1e3026'};
  background: ${isDark ? '#191309' : '#fffdf7'};
  isolation: isolate; opacity: 0;
}
.page.is-ready { opacity: 1; }
@supports (width: 1cqi) {
  .page {
    --line-row-height: calc((100cqb - 24px) / ${lineCount});
    --quran-font-size: min(${baseFontSize}px, calc(var(--line-row-height) * 1.02), 17cqi);
  }
}
.page-header {
  display: flex; flex: 0 0 17px; align-items: center; justify-content: space-between;
  position: relative; z-index: 1; padding: 0 4px;
  border-bottom: 1px solid ${isDark ? 'rgba(138, 112, 61, 0.22)' : 'rgba(197, 163, 99, 0.3)'};
  margin-bottom: 1px;
}
.header-label {
  min-width: 0; color: ${isDark ? '#c5b690' : '#6f582e'};
  font: 600 11px "Noto Naskh Arabic", "Amiri", "Traditional Arabic", sans-serif;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.header-ornament, .page-num-bracket {
  position: relative; display: inline-block; flex: none; width: 9px; height: 9px;
  border: 1px solid currentColor; border-radius: 50%;
}
.header-ornament { color: ${isDark ? '#8a703d' : '#bba064'}; opacity: 0.85; }
.header-ornament::after, .page-num-bracket::after {
  content: ''; position: absolute; inset: 1.5px; border-radius: 50%; background: currentColor;
}
.lines {
  display: grid; position: relative; flex: 1 1 auto;
  padding: 6px 0;
  grid-template-rows: repeat(${lineCount}, var(--mushaf-row-height, minmax(0, 1fr)));
  align-content: center; width: 100%; min-height: 0; overflow: hidden;
}
.line {
  display: flex; align-items: center; justify-content: center; align-self: stretch;
  direction: rtl; font-size: var(--quran-rendered-font-size, var(--quran-font-size));
  text-align: center; line-height: 1.12; min-width: 0; overflow: hidden;
}
.line-inner {
  display: inline-block; white-space: nowrap;
  font-size: inherit; line-height: inherit;
}
.line.is-justified .line-inner {
  display: block; width: calc(100% - 2px);
  text-align: justify; text-align-last: justify;
}
.word {
  display: inline; border: 0; padding: 0; background: transparent;
  font-family: "ShubaPage";
  font-size: var(--quran-rendered-font-size, var(--quran-font-size));
  line-height: 1.15; direction: rtl; white-space: nowrap; letter-spacing: 0;
  font-kerning: normal; text-rendering: geometricPrecision; unicode-bidi: isolate;
}
.ayah-source { position: absolute; left: -9999px; top: 0; visibility: hidden; }
.surah-title, .opening-basmala {
  display: flex; align-items: center; justify-content: center; grid-column: 1;
  min-width: 0; text-align: center;
}
.surah-title { position: relative; z-index: 1; width: 100%; margin: 6px 0; }
.surah-title-container { display: block; width: 100%; position: relative; aspect-ratio: 8.7267 / 1; container-type: inline-size; }
.st-art { position: absolute; inset: 0; background: url("${surahArtUri}") center / 100% 100% no-repeat; }
.st-name {
  position: absolute; left: 27.5%; width: 45%; top: 0; height: 100%;
  display: flex; align-items: center; justify-content: center;
  font-family: "Noto Naskh Arabic", serif; font-weight: 700; font-size: 6.6cqi;
  color: #1c1a10; white-space: nowrap; padding-bottom: 0.4cqi;
}
.st-glyph { width: 100%; height: 86%; fill: #1c1a10; }
.st-med {
  position: absolute; top: 50%; width: 8.4cqi; height: 8.4cqi; transform: translate(-50%, -50%);
  border-radius: 50%; background: #1f8a45;
  box-shadow: 0 0 0 0.45cqi #fbf8ee, 0 0 0 0.65cqi #2a2a1e, 0 0 0 1cqi #c8a45c;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  color: #fff; font-family: "Noto Naskh Arabic", serif; line-height: 1; z-index: 2;
}
.st-start { left: 21%; }
.st-end { left: 79%; }
.st-label { font-size: 2.3cqi; font-weight: 600; margin-bottom: 0.3cqi; }
.st-value { font-size: 3.2cqi; font-weight: 700; }
.opening-basmala {
  color: ${isDark ? '#f2ead8' : '#263a30'};
  font-family: "ShubaPage";
  font-size: calc(var(--quran-rendered-font-size, var(--quran-font-size)) * 1.05);
  padding: 14px 0 10px; white-space: nowrap; overflow: hidden;
}
.page-footer {
  display: flex; flex: 0 0 18px; align-items: center; justify-content: center;
  position: relative; z-index: 1; padding-top: 1px;
  border-top: 1px solid ${isDark ? 'rgba(138, 112, 61, 0.22)' : 'rgba(197, 163, 99, 0.3)'};
  margin-top: 1px;
}
.page-number-ornament { display: inline-flex; align-items: center; gap: 5px; }
.page-num-bracket { color: ${isDark ? '#8a703d' : '#c5a363'}; }
.page-number {
  color: ${isDark ? '#c5b690' : '#6f582e'};
  font: 600 12px "Noto Naskh Arabic", "Amiri", "Traditional Arabic", sans-serif;
  min-width: 20px; text-align: center;
}
</style>
</head>
<body>
<main class="page" aria-label="صفحة المصحف">
  <header class="page-header">
    <span class="header-label">${escapeHtml(headerSurah)}</span>
    <span class="header-ornament" aria-hidden="true"></span>
    <span class="header-label">${escapeHtml(headerJuz)}</span>
  </header>
  <section class="lines" id="mushaf-lines">${rowsHtml}</section>
  <footer class="page-footer">
    <div class="page-number-ornament">
      <span class="page-num-bracket" aria-hidden="true"></span>
      <span class="page-number">${toArabicDigits(page.n)}</span>
      <span class="page-num-bracket" aria-hidden="true"></span>
    </div>
  </footer>
  <div id="ayah-source" class="ayah-source">${ayahBlocks}</div>
</main>
<script>
(function () {
  var LINE_COUNT = ${lineCount};
  var linesElement = document.getElementById('mushaf-lines');
  var pageElement = document.querySelector('.page');
  var source = document.getElementById('ayah-source');
  var JUSTIFY_MIN_RATIO = 0.82;

  function rows() {
    return Array.prototype.slice.call(linesElement.querySelectorAll('.line'));
  }

  /**
   * Plans the page at one font size.
   *
   * The printed page is one stream of words: an ayah starts on the line the
   * dataset gives it and ends on the line it gives it, and the next ayah
   * carries on from wherever it ended, often on that same line. So the words
   * are packed into the lines in order, sharing each line, and the size is
   * judged by whether every ayah lands on the line it was printed on.
   */
  function plan(size, column) {
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.font = size + 'px ShubaPage';
    var space = ctx.measureText(' ').width;
    var blocks = Array.prototype.slice.call(source.querySelectorAll('.ayah-source'));
    var used = {};
    var groups = {};
    var widths = {};
    var overflow = 0;
    var lineError = 0;
    blocks.forEach(function (block) {
      var nodes = Array.prototype.slice.call(block.querySelectorAll('.word'));
      var words = nodes.map(function (node) { return node.textContent || ''; });
      var measures = words.map(function (text) { return ctx.measureText(text).width; });
      var sura = block.getAttribute('data-sura');
      var ayah = block.getAttribute('data-ayah');
      var start = Math.max(1, Math.min(LINE_COUNT, Number(block.getAttribute('data-start')) || 1));
      var end = Math.max(start, Math.min(LINE_COUNT, Number(block.getAttribute('data-end')) || start));
      var line = start;
      for (var index = 0; index < measures.length; index += 1) {
        var group = groups[line];
        var extra = measures[index] + (group && group.length ? space : 0);
        if (line < end && group && group.length && used[line] + extra > column - 8) {
          line += 1;
          extra = measures[index];
        }
        if (!groups[line]) groups[line] = [];
        groups[line].push({ sura: sura, ayah: ayah, text: words[index] });
        used[line] = (used[line] || 0) + extra;
        widths[line] = used[line];
        if (used[line] > column) overflow = Math.max(overflow, used[line] - column);
      }
      lineError += Math.abs(line - end);
    });
    return { groups: groups, widths: widths, overflow: overflow, lineError: lineError };
  }

  function draw(planned) {
    var byLine = {};
    rows().forEach(function (row) {
      var inner = row.querySelector('.line-inner');
      inner.innerHTML = '';
      byLine[Number(row.getAttribute('data-line'))] = inner;
    });
    Object.keys(planned.groups).forEach(function (key) {
      var inner = byLine[Number(key)];
      if (!inner) return;
      planned.groups[key].forEach(function (word, position) {
        if (position) inner.appendChild(document.createTextNode(' '));
        var span = document.createElement('span');
        span.className = 'word';
        span.textContent = word.text;
        span.setAttribute('data-sura', word.sura);
        span.setAttribute('data-ayah', word.ayah);
        inner.appendChild(span);
      });
    });
  }

  function justify(lastLine) {
    rows().forEach(function (row) {
      var line = Number(row.getAttribute('data-line'));
      row.classList.remove('is-justified');
      if (line === lastLine) return;
      var inner = row.querySelector('.line-inner');
      if (!inner) return;
      if (inner.querySelectorAll('.word').length < 2) return;
      var column = row.clientWidth;
      var width = inner.getBoundingClientRect().width;
      if (column > 0 && width >= column * JUSTIFY_MIN_RATIO) row.classList.add('is-justified');
    });
  }

  function fit() {
    var column = 0;
    rows().forEach(function (row) {
      if (!row.querySelector('.word')) return;
      column = Math.max(column, row.clientWidth);
    });
    var available = linesElement.clientHeight;
    if (column <= 0 || available <= 0) return;
    var rowHeight = (available - 12) / LINE_COUNT;
    linesElement.style.setProperty('--mushaf-row-height', rowHeight.toFixed(2) + 'px');

    var best = null;
    var size = 12;
    while (size <= 48) {
      var planned = plan(size, column);
      var score = planned.overflow * 40 + planned.lineError * 10;
      if (!best || score < best.score || (score === best.score && size > best.size)) {
        best = { size: size, score: score, plan: planned };
      }
      size += 0.25;
    }
    // The reader's page area is not always as tall as it is wide: on a short
    // phone the lines must stay inside their row, so the size is capped by the
    // row height as well as by the column width.
    var chosen = Math.min(best.size, rowHeight / 1.12);
    linesElement.style.setProperty('--quran-rendered-font-size', chosen.toFixed(2) + 'px');
    var finalPlan = best.plan;
    draw(finalPlan);
    var lastLine = 0;
    Object.keys(finalPlan.groups).forEach(function (key) {
      if (finalPlan.groups[key].length) lastLine = Math.max(lastLine, Number(key));
    });
    justify(lastLine);
    document.documentElement.setAttribute(
      'data-fit',
      [chosen.toFixed(2), column, available, rowHeight.toFixed(1), lastLine, finalPlan.lineError].join('|'),
    );
    pageElement.classList.add('is-ready');
  }

  function start() {
    requestAnimationFrame(fit);
    if (document.fonts && document.fonts.load) {
      document.fonts.load('20px ShubaPage').then(function () {
        requestAnimationFrame(fit);
      }).catch(function () {});
    }
  }

  start();
  window.addEventListener('resize', function () { requestAnimationFrame(fit); });
})();
</script>
</body>
</html>`;
}
