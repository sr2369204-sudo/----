import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

import { recitationStatesJs } from '../src/features/reader/services/mushaf-page-markup.ts';

/**
 * The page is handed the whole set of marks on every update, several times a
 * second while he recites. If it answers by clearing every word and adding the
 * classes back, each pass restarts the reveal animation: the page blinks and
 * words vanish for a frame. And if it looks each word up with its own
 * `querySelector`, one page update costs hundreds of DOM searches on the main
 * thread, which is the stutter he felt.
 *
 * So the page keeps an index of the word buttons and only touches a word whose
 * mark actually changed. These tests hold it to that.
 */
function makePage(words) {
  const stats = { wordQueries: 0, markedQueries: 0, removes: 0, adds: 0 };
  const elements = words.map(([surah, ayah, position]) => {
    const classes = new Set();
    const element = {
      attributes: { 'data-surah': String(surah), 'data-ayah': String(ayah), 'data-position': String(position) },
      getAttribute: (name) => element.attributes[name],
      classList: {
        contains: (name) => classes.has(name),
        add: (name) => {
          stats.adds += 1;
          classes.add(name);
        },
        remove: (...names) => {
          stats.removes += 1;
          for (const name of names) classes.delete(name);
        },
      },
      classes,
    };
    return element;
  });
  const body = { classes: new Set(), classList: { toggle: (name, on) => (on ? body.classes.add(name) : body.classes.delete(name)) } };
  const document = {
    body,
    querySelectorAll: (selector) => {
      if (selector === '[data-kind="word"]') {
        stats.wordQueries += 1;
        return elements;
      }
      stats.markedQueries += 1;
      return elements.filter((element) => element.classes.has('recitation-ok') || element.classes.has('recitation-wrong'));
    },
  };
  const context = vm.createContext({ document, window: {}, Map });
  vm.runInContext(recitationStatesJs(), context);
  return { context, elements, stats };
}

test('applying the same marks twice changes nothing the second time', () => {
  const { context, stats } = makePage([
    [1, 1, 1],
    [1, 1, 2],
    [1, 2, 1],
  ]);
  const entries = [
    [1, 1, 1, 0],
    [1, 1, 2, 0],
  ];
  vm.runInContext(`setRecitationStates(${JSON.stringify(entries)})`, context);
  const afterFirst = { ...stats };
  vm.runInContext(`setRecitationStates(${JSON.stringify(entries)})`, context);
  assert.equal(stats.adds, afterFirst.adds, 'a word already painted must not be painted again');
  assert.equal(stats.removes, afterFirst.removes, 'a word already painted must not be cleared and re-added');
});

test('the word buttons are indexed once, not searched for on every update', () => {
  const { context, stats } = makePage([
    [1, 1, 1],
    [1, 1, 2],
  ]);
  const entries = [[1, 1, 1, 0]];
  vm.runInContext(`setRecitationStates(${JSON.stringify(entries)})`, context);
  vm.runInContext(`setRecitationStates(${JSON.stringify(entries)})`, context);
  vm.runInContext(`setRecitationStates(${JSON.stringify(entries)})`, context);
  assert.equal(stats.wordQueries, 1, 'three page updates must not walk the page three times');
  assert.equal(stats.markedQueries, 0, 'a page update must never sweep every marked word');
});

test('words outside the update are left exactly as they are', () => {
  const { context, elements } = makePage([
    [1, 1, 1],
    [1, 2, 1],
  ]);
  vm.runInContext(`setRecitationStates(${JSON.stringify([[1, 1, 1, 0]])})`, context);
  assert.equal(elements[0].classes.has('recitation-ok'), true);
  assert.equal(elements[1].classes.size, 0, 'a later ayah must not be touched by an earlier ayah update');
});

test('a painted word keeps its colour when a later verdict disagrees', () => {
  const { context, elements } = makePage([[1, 1, 1]]);
  vm.runInContext(`setRecitationStates(${JSON.stringify([[1, 1, 1, 0]])})`, context);
  vm.runInContext(`setRecitationStates(${JSON.stringify([[1, 1, 1, 1]])})`, context);
  assert.equal(elements[0].classes.has('recitation-ok'), true, 'green must not be taken back');
  assert.equal(elements[0].classes.has('recitation-wrong'), false);
});

test('stopping puts every word back', () => {
  const { context, elements } = makePage([
    [1, 1, 1],
    [1, 1, 2],
  ]);
  vm.runInContext(`setRecitationStates(${JSON.stringify([[1, 1, 1, 0], [1, 1, 2, 1]])})`, context);
  vm.runInContext('setRecitationListening(false)', context);
  assert.equal(elements[0].classes.size, 0);
  assert.equal(elements[1].classes.size, 0);
});
