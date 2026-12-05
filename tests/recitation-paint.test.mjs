import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const {
  clearRecitationScript,
  marksFromUpdate,
  mergeMarks,
  recitationStatesScript,
} = await import('../src/features/recitation/paint.ts');
const { recitationStateCss, recitationStatesJs, renderMushafLinesHtml } = await import(
  '../src/features/reader/services/mushaf-page-markup.ts'
);

function update(marks) {
  return { status: 'following', position: null, matched: 0, heard: 0, confidence: 0, marks };
}

function word(status, surahNumber, ayahNumber, position) {
  return { status, text: 'x', surahNumber, ayahNumber, position };
}

test('only words with a verdict become a colour', () => {
  const marks = marksFromUpdate(
    update([
      word('ok', 2, 1, 1),
      word('close', 2, 1, 2),
      word('wrong', 2, 1, 3),
      word('missing', 2, 1, 4),
      { status: 'extra', text: 'x' },
    ]),
  );
  assert.deepEqual(marks, [
    { surahNumber: 2, ayahNumber: 1, position: 1, state: 'ok' },
    { surahNumber: 2, ayahNumber: 1, position: 2, state: 'ok' },
    { surahNumber: 2, ayahNumber: 1, position: 3, state: 'wrong' },
  ]);
});

test('a word recited twice keeps the verdict he finished on', () => {
  const marks = marksFromUpdate(
    update([word('wrong', 2, 1, 3), word('ok', 2, 1, 3)]),
  );
  assert.deepEqual(marks, [{ surahNumber: 2, ayahNumber: 1, position: 3, state: 'ok' }]);
});

test('the page keeps what he recited, and the list stays bounded', () => {
  const first = [{ surahNumber: 2, ayahNumber: 1, position: 1, state: 'ok' }];
  const merged = mergeMarks(first, [
    { surahNumber: 2, ayahNumber: 1, position: 1, state: 'wrong' },
    { surahNumber: 2, ayahNumber: 1, position: 2, state: 'ok' },
  ]);
  assert.deepEqual(merged, [
    { surahNumber: 2, ayahNumber: 1, position: 1, state: 'wrong' },
    { surahNumber: 2, ayahNumber: 1, position: 2, state: 'ok' },
  ]);
  const many = Array.from({ length: 10 }, (_, i) => ({
    surahNumber: 1,
    ayahNumber: 1,
    position: i + 1,
    state: 'ok',
  }));
  assert.equal(mergeMarks(many, [], 5).length, 5);
  assert.equal(mergeMarks(many, [{ surahNumber: 1, ayahNumber: 1, position: 11, state: 'ok' }], 5).length, 5);
});

test('the painting script carries numbers and a function name, nothing else', () => {
  const script = recitationStatesScript([
    { surahNumber: 2, ayahNumber: 255, position: 3, state: 'ok' },
    { surahNumber: 2, ayahNumber: 255, position: 4, state: 'wrong' },
  ]);
  assert.equal(script, 'window.setRecitationStates?.([[2,255,3,0],[2,255,4,1]]); true;');
  // No markup, no attribute, no element and no style can be injected through it.
  for (const forbidden of ['<', '>', 'style', 'class', 'innerHTML', 'insertAdjacent']) {
    assert.equal(script.includes(forbidden), false, forbidden);
  }
  assert.equal(clearRecitationScript(), 'window.setRecitationStates?.([]); true;');
});

test('the page may only change a word visibility and colour, never its layout', () => {
  const allowed = new Set(['color', 'opacity', 'transition', 'animation', 'transform']);
  // Anything here would move the mushaf on the page, which he forbade.
  const forbidden = /font|size|spacing|padding|margin|border|display|background|width|height|position|line-height|letter|float|flex|gap/i;
  for (const isDark of [true, false]) {
    const full = recitationStateCss(isDark);
    // Keyframes are animations, not page styles; they are checked separately.
    const css = full.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '');
    const declarations = [...css.matchAll(/\{([^}]*)\}/g)].flatMap((match) =>
      match[1]
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => part.slice(0, part.indexOf(':')).trim())
        // Keyframe steps (from, to, 15%) are not properties.
        .filter((property) => !['from', 'to'].includes(property) && !/^\d+%$/.test(property)),
    );
    assert.ok(declarations.length >= 4, full);
    for (const property of declarations) {
      assert.ok(!forbidden.test(property), 'the page must not change ' + property);
      assert.ok(allowed.has(property), 'unexpected property ' + property);
    }
    const selectors = [...css.matchAll(/([^{}]+)\{/g)]
      .map((match) => match[1].trim())
      .filter(
        (selector) =>
          !selector.startsWith('@keyframes') &&
          !selector.includes('%') &&
          selector !== 'from' &&
          selector !== 'to',
      );
    for (const selector of selectors) {
      assert.ok(
        selector === '.word' ||
          selector === 'body.tasmi3-listening .word' ||
          selector === 'body.tasmi3-listening .word.recitation-ok' ||
          selector === 'body.tasmi3-listening .word.recitation-wrong',
        'unexpected selector ' + selector,
      );
    }
  }
});

test('a hidden word is never accused: only correct words are revealed', () => {
  const css = recitationStateCss(false);
  assert.match(css, /body\.tasmi3-listening \.word \{ opacity: 0; \}/);
  assert.match(css, /recitation-ok[^}]*opacity: 1/);
  assert.match(css, /recitation-wrong[^}]*animation/);
  // A wrong word ends its animation hidden again: it is shown, not revealed.
  assert.match(css, /100% \{ opacity: 0; \}/);
});

test('a word carries its position, so a state can be found without touching the markup', () => {
  const page = {
    pageNumber: 1,
    juzNumber: 1,
    lines: [
      {
        lineNumber: 1,
        words: [
          {
            id: '2:255:1',
            surahNumber: 2,
            ayahNumber: 255,
            position: 1,
            charType: 'word',
            codeV2: 'GLYPH_1',
            textUthmani: 'اللَّهُ',
            lineNumber: 1,
          },
          {
            id: '2:255:2',
            surahNumber: 2,
            ayahNumber: 255,
            position: 2,
            charType: 'word',
            codeV2: 'GLYPH_2',
            textUthmani: 'لَا',
            lineNumber: 1,
          },
        ],
      },
    ],
    ayahs: [{ surahNumber: 2, ayahNumber: 255, words: [] }],
  };
  const html = renderMushafLinesHtml(page);
  assert.ok(html.includes('data-position="1"'));
  assert.ok(html.includes('data-position="2"'));
  // The page's own attributes and layout are untouched.
  assert.ok(html.includes('id="word-2:255:1"'));
  assert.ok(html.includes('data-kind="word"'));
  assert.equal(html.includes('style="color'), false);
  assert.equal(/<button[^>]*style=/.test(html), false);
});

/** A page stub with the four word buttons this test needs. */
function fakePage() {
  const classes = new Set();
  const words = [
    ['2', '255', '1'],
    ['2', '255', '2'],
    ['2', '255', '3'],
  ].map(([surah, ayah, position]) => {
    const own = new Set();
    return {
      dataset: { kind: 'word', surah, ayah, position },
      classList: {
        add: (name) => own.add(name),
        remove: (...names) => names.forEach((name) => own.delete(name)),
        has: (name) => own.has(name),
        contains: (name) => own.has(name),
      },
      own,
    };
  });
  const document = {
    body: { classList: { toggle() {} } },
    querySelectorAll: (selector) => {
      if (selector === '[data-kind="word"]') return words;
      return selector === '.recitation-ok, .recitation-wrong'
        ? words.filter((word) => word.own.has('recitation-ok') || word.own.has('recitation-wrong'))
        : [];
    },
    querySelector: (selector) => {
      const match = selector.match(
        /\[data-kind="word"\]\[data-surah="(\d+)"\]\[data-ayah="(\d+)"\]\[data-position="(\d+)"\]/,
      );
      if (!match) return null;
      return (
        words.find(
          (word) =>
            word.dataset.surah === match[1] &&
            word.dataset.ayah === match[2] &&
            word.dataset.position === match[3],
        ) ?? null
      );
    },
  };
  const window = {};
  const run = new Function(
    'document',
    'window',
    `${recitationStatesJs()}; return { setStates: window.setRecitationStates, setListening: window.setRecitationListening };`,
  );
  const api = run(document, window);
  return { setStates: api.setStates, setListening: api.setListening, words };
}

test('the page function colours the words it is given and never takes it back', () => {
  const page = fakePage();
  page.setStates([
    [2, 255, 1, 0],
    [2, 255, 3, 1],
  ]);
  assert.equal(page.words[0].own.has('recitation-ok'), true);
  assert.equal(page.words[2].own.has('recitation-wrong'), true);
  assert.equal(page.words[1].own.size, 0);
  // A word that is not on this page is ignored, not created.
  page.setStates([[9, 9, 9, 0]]);
  assert.equal(page.words[0].own.has('recitation-ok'), true);
  assert.equal(page.words[2].own.has('recitation-wrong'), true);
  // A painted word keeps its colour whatever arrives later: he saw words come
  // back and go again, and a colour that can be taken away is not a record.
  page.setStates([]);
  assert.equal(page.words[0].own.has('recitation-ok'), true);
  page.setStates([[2, 255, 1, 1]]);
  assert.equal(page.words[0].own.has('recitation-ok'), true, 'a later verdict must not repaint a painted word');
});

test('stopping puts every word back to normal', () => {
  const page = fakePage();
  page.setStates([[2, 255, 1, 0]]);
  assert.equal(page.words[0].own.has('recitation-ok'), true);
  page.setListening(false);
  assert.equal(page.words[0].own.size, 0);
});
