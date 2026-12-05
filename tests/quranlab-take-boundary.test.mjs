import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { marksFromUpdate, mergeMarks, statesFrom } from '../src/features/recitation/paint.ts';
import { recitationStatesJs } from '../src/features/reader/services/mushaf-page-markup.ts';

/**
 * The model ends its own take on a breath. A recitation is many takes, and the
 * page must read as one record: a word painted in the first take is still
 * painted when the second take's words arrive. Losing them at a take boundary
 * is what emptied the page mid-ayah.
 */
function pageOf(words) {
  const classes = new Map(words.map(([s, a, w]) => [`${s}:${a}:${w}`, new Set()]));
  const els = words.map(([s, a, w]) => {
    const own = classes.get(`${s}:${a}:${w}`);
    return {
      dataset: { surah: String(s), ayah: String(a), position: String(w) },
      classList: {
        contains: (n) => own.has(n),
        add: (n) => own.add(n),
        remove: (...ns) => ns.forEach((n) => own.delete(n)),
      },
    };
  });
  const doc = { body: { classList: { toggle() {} } }, querySelectorAll: (sel) => (sel === '[data-kind="word"]' ? els : []), querySelector: () => null };
  const win = {};
  new Function('document', 'window', `${recitationStatesJs()}`)(doc, win);
  return { win, classes };
}

/** What the page sends at the end of a take: { s, a, w, ok }. */
const asMarks = (items) =>
  marksFromUpdate({
    marks: items.map((i) => ({ surahNumber: i.s, ayahNumber: i.a, position: i.w, status: i.ok ? 'ok' : 'wrong' })),
  });

test('a word painted in one take stays painted through the next', () => {
  const words = [[1, 1, 1], [1, 1, 2], [1, 1, 3], [1, 1, 4]];
  const { win, classes } = pageOf(words);
  let marks = [];

  // take one: the first two words
  marks = mergeMarks(marks, asMarks([{ s: 1, a: 1, w: 1, ok: true }, { s: 1, a: 1, w: 2, ok: true }]));
  win.setRecitationStates(statesFrom(marks));
  assert.equal(classes.get('1:1:1').has('recitation-ok'), true);

  // take two: two more words, and the page is handed the whole record again
  marks = mergeMarks(marks, asMarks([{ s: 1, a: 1, w: 3, ok: true }, { s: 1, a: 1, w: 4, ok: false }]));
  win.setRecitationStates(statesFrom(marks));
  assert.equal(classes.get('1:1:1').has('recitation-ok'), true, 'the first take must survive');
  assert.equal(classes.get('1:1:2').has('recitation-ok'), true, 'the first take must survive');
  assert.equal(classes.get('1:1:3').has('recitation-ok'), true);
  assert.equal(classes.get('1:1:4').has('recitation-wrong'), true);
});

test('the flags of his take, as the page sends them, land as four words', () => {
  // The take of 12:42:54: 12 flagged sites, four words painted.
  const words = [[1, 1, 1], [1, 1, 2], [1, 1, 3], [1, 1, 4]];
  const { win, classes } = pageOf(words);
  const items = [
    { s: 1, a: 1, w: 1, ok: false },
    { s: 1, a: 1, w: 2, ok: true },
    { s: 1, a: 1, w: 3, ok: true },
    { s: 1, a: 1, w: 4, ok: false },
  ];
  const marks = mergeMarks([], asMarks(items));
  win.setRecitationStates(statesFrom(marks));
  assert.equal(classes.get('1:1:1').has('recitation-wrong'), true);
  assert.equal(classes.get('1:1:2').has('recitation-ok'), true);
  assert.equal(classes.get('1:1:3').has('recitation-ok'), true);
  assert.equal(classes.get('1:1:4').has('recitation-wrong'), true);
});

test('a mark that arrives after the take ended is still applied', () => {
  const marks = mergeMarks([], asMarks([{ s: 1, a: 1, w: 1, ok: true }]));
  assert.equal(marks.length, 1);
  assert.equal(marks[0].state, 'ok');
});

test('the hook keeps a mark from a take that has just ended', () => {
  // The take ends on silence while the recitation is still on. The marks of
  // that take belong to the recitation, so the guard on them is "is he still
  // reciting", not "is this the same take".
  const src = fs.readFileSync(
    new URL('../src/features/recitation/use-live-recitation.ts', import.meta.url),
    'utf8',
  );
  const start = src.indexOf('onMarks: (marks) => {');
  assert.notEqual(start, -1, 'the hook must still take marks from the page');
  const body = src.slice(start, src.indexOf('onKeyNeeded:', start));
  assert.match(body, /if \(!runningRef\.current\) return;/, 'the guard must be the recitation, not the take');
  assert.doesNotMatch(body, /generationRef/, 'a take boundary must not drop marks');
});

test('stopping keeps his marks; the next recitation is what clears them', () => {
  const src = fs.readFileSync(
    new URL('../src/features/recitation/use-live-recitation.ts', import.meta.url),
    'utf8',
  );
  const stopAt = src.indexOf('const stop = useCallback(');
  assert.notEqual(stopAt, -1);
  const stopBody = src.slice(stopAt, src.indexOf('}, [stream]);', stopAt));
  assert.doesNotMatch(stopBody, /marksRef\.current = \[\]/, 'a stop must not wipe the words he earned');
  assert.doesNotMatch(stopBody, /setStates\(\[\]\)/, 'a stop must not wipe the words he earned');
  assert.match(stopBody, /runningRef\.current = false/, 'the marks of the last take must still be accepted');
  const startBody = src.slice(src.indexOf('setPreparing(true);'), stopAt);
  assert.match(startBody, /marksRef\.current = \[\]/, 'a new recitation starts from a clean page');
});
