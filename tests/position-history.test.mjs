import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_POSITION_HISTORY,
  loadReadingPositionHistory,
  orderForPager,
  parsePositionHistory,
  recordReadingPosition,
  saveLastReadingPosition,
  serializePositionHistory,
  togglePinnedPosition,
  togglePinnedReadingPosition,
} from '../src/features/reader/services/reading-progress.ts';

const LAST_POSITION_KEY = 'reader.lastPosition';
const POSITION_HISTORY_KEY = 'reader.positionHistory';

function createSettingsDatabase(initialSettings = new Map()) {
  const settings = new Map(initialSettings);
  return {
    settings,
    async getFirstAsync(_sql, key) {
      const value = settings.get(key);
      return value === undefined ? null : { value };
    },
    async runAsync(_sql, key, value) {
      settings.set(key, value);
    },
  };
}

function entry(surahNumber, ayahNumber, pageNumber, pinned = false, at = '2026-12-07T20:00:00.000Z') {
  return { surahNumber, ayahNumber, pageNumber, at, pinned };
}

function history(entries) {
  return serializePositionHistory(entries);
}

test('a place is filed newest first', () => {
  const first = recordReadingPosition([], { surahNumber: 20, ayahNumber: 1, pageNumber: 312 });
  const second = recordReadingPosition(first, { surahNumber: 114, ayahNumber: 1, pageNumber: 604 });
  assert.deepEqual(
    second.map((item) => item.surahNumber),
    [114, 20],
  );
});

test('reading on inside a surah moves that place instead of repeating it', () => {
  const first = recordReadingPosition([], { surahNumber: 20, ayahNumber: 1, pageNumber: 312 });
  const second = recordReadingPosition(first, { surahNumber: 20, ayahNumber: 20, pageNumber: 316 });
  assert.equal(second.length, 1);
  assert.equal(second[0].ayahNumber, 20);
  assert.equal(second[0].pageNumber, 316);
});

test('the same place twice in a row is one entry', () => {
  const once = recordReadingPosition([], { surahNumber: 3, ayahNumber: 7, pageNumber: 50 });
  const twice = recordReadingPosition(once, { surahNumber: 3, ayahNumber: 7, pageNumber: 50 });
  assert.equal(twice.length, 1);
});

test('returning to an older place brings it back to the front', () => {
  const three = [entry(3, 1, 50), entry(2, 1, 20), entry(1, 1, 1)];
  const revisited = recordReadingPosition(three, { surahNumber: 1, ayahNumber: 5, pageNumber: 2 });
  assert.deepEqual(
    revisited.map((item) => item.surahNumber),
    [1, 3, 2],
  );
  assert.equal(revisited[0].ayahNumber, 5);
});

test('the card holds four places in all', () => {
  assert.equal(MAX_POSITION_HISTORY, 4);
  let list = [];
  for (let surah = 1; surah <= MAX_POSITION_HISTORY + 2; surah += 1) {
    list = recordReadingPosition(list, { surahNumber: surah, ayahNumber: 1, pageNumber: 1 });
  }
  assert.equal(list.length, MAX_POSITION_HISTORY);
  assert.equal(list[0].surahNumber, MAX_POSITION_HISTORY + 2);
  assert.equal(
    list.some((item) => item.surahNumber === 1),
    false,
  );
});

test('a pinned place is one of the four and is never dropped', () => {
  let list = [entry(1, 1, 1, true)];
  for (let surah = 2; surah <= MAX_POSITION_HISTORY + 6; surah += 1) {
    list = recordReadingPosition(list, { surahNumber: surah, ayahNumber: 1, pageNumber: 1 });
  }
  const pinned = list.filter((item) => item.pinned);
  const unpinned = list.filter((item) => !item.pinned);
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].surahNumber, 1);
  assert.equal(unpinned.length, MAX_POSITION_HISTORY - 1);
  assert.equal(list.length, MAX_POSITION_HISTORY);
});

test('pinning a listed place leaves room for one fewer of the others', () => {
  let list = [];
  for (let surah = 1; surah <= MAX_POSITION_HISTORY; surah += 1) {
    list = recordReadingPosition(list, { surahNumber: surah, ayahNumber: 1, pageNumber: 1 });
  }
  const pinned = togglePinnedPosition(list, 3);
  assert.equal(pinned.length, MAX_POSITION_HISTORY);

  const withNew = recordReadingPosition(pinned, { surahNumber: 9, ayahNumber: 1, pageNumber: 1 });
  assert.equal(withNew.length, MAX_POSITION_HISTORY);
  assert.equal(withNew.find((item) => item.pinned)?.surahNumber, 3);
  assert.equal(
    withNew.some((item) => item.surahNumber === 1),
    false,
  );
});

test('a stored history longer than four reads back as four, pin kept', () => {
  const stored = history([
    entry(6, 1, 6),
    entry(5, 1, 5),
    entry(4, 1, 4),
    entry(3, 1, 3),
    entry(2, 1, 2),
    entry(1, 1, 1, true),
  ]);
  const parsed = parsePositionHistory(stored);
  assert.equal(parsed.length, MAX_POSITION_HISTORY);
  assert.equal(parsed.find((item) => item.pinned)?.surahNumber, 1);
});

test('pinning a second place releases the first', () => {
  const list = togglePinnedPosition([entry(1, 1, 1), entry(2, 1, 2), entry(3, 1, 3)], 2);
  assert.deepEqual(
    list.map((item) => item.pinned),
    [false, true, false],
  );
  const moved = togglePinnedPosition(list, 3);
  assert.deepEqual(
    moved.map((item) => item.pinned),
    [false, false, true],
  );
});

test('pinning the same place again unpins it', () => {
  const list = togglePinnedPosition([entry(1, 1, 1, true)], 1);
  assert.equal(list[0].pinned, false);
});

test('pinning a place that is not in the list changes nothing', () => {
  const list = [entry(1, 1, 1)];
  assert.equal(togglePinnedPosition(list, 9), list);
});

test('the pager runs oldest on the left and lands on the newest', () => {
  const ordered = orderForPager([entry(3, 1, 50), entry(2, 1, 20), entry(1, 1, 1)]);
  assert.deepEqual(
    ordered.map((item) => item.surahNumber),
    [1, 2, 3],
  );
});

test('a pinned place takes the landing slot of the pager', () => {
  const ordered = orderForPager([entry(3, 1, 50), entry(2, 1, 20, true), entry(1, 1, 1)]);
  assert.deepEqual(
    ordered.map((item) => item.surahNumber),
    [1, 3, 2],
  );
  assert.equal(ordered[ordered.length - 1].pinned, true);
});

test('an unreadable history reads as empty instead of breaking the card', () => {
  assert.deepEqual(parsePositionHistory(null), []);
  assert.deepEqual(parsePositionHistory('{'), []);
  assert.deepEqual(parsePositionHistory('{"format":"other","version":1,"entries":[]}'), []);
  assert.deepEqual(parsePositionHistory(JSON.stringify({ format: 'mushaf-reading-position-history', version: 1, entries: 'x' })), []);
});

test('bad entries are dropped and the rest still read', () => {
  const stored = JSON.stringify({
    format: 'mushaf-reading-history',
    version: 1,
    entries: [],
  });
  assert.deepEqual(parsePositionHistory(stored), []);

  const good = history([entry(20, 1, 312), entry(114, 1, 604)]);
  const withBadRow = good.replace(
    '"surahNumber":20',
    '"surahNumber":200',
  );
  const parsed = parsePositionHistory(withBadRow);
  assert.deepEqual(
    parsed.map((item) => item.surahNumber),
    [114],
  );
});

test('a place is listed once and only one place stays pinned', () => {
  const stored = history([entry(20, 1, 312, true), entry(20, 2, 313, true), entry(114, 1, 604, true)]);
  const parsed = parsePositionHistory(stored);
  assert.deepEqual(
    parsed.map((item) => item.surahNumber),
    [20, 114],
  );
  assert.deepEqual(
    parsed.map((item) => item.pinned),
    [true, false],
  );
});

test('the history survives a round trip through storage text', () => {
  const list = [entry(20, 4, 312, true), entry(114, 1, 604)];
  assert.deepEqual(parsePositionHistory(history(list)), list);
});

test('a reader with only a last position gets it as the first place', async () => {
  const database = createSettingsDatabase(
    new Map([
      [
        LAST_POSITION_KEY,
        JSON.stringify({
          format: 'mushaf-last-reading-position',
          version: 1,
          surahNumber: 20,
          ayahNumber: 4,
          pageNumber: 312,
        }),
      ],
    ]),
  );
  const list = await loadReadingPositionHistory(database);
  assert.equal(list.length, 1);
  assert.equal(list[0].surahNumber, 20);
  assert.equal(list[0].pinned, false);
  assert.equal(database.settings.has(POSITION_HISTORY_KEY), true);
});

test('saving a position returns the history the card should show', async () => {
  const database = createSettingsDatabase();
  const list = await saveLastReadingPosition(database, {
    surahNumber: 36,
    ayahNumber: 12,
    pageNumber: 441,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].surahNumber, 36);
  assert.equal(database.settings.has(LAST_POSITION_KEY), true);
  assert.deepEqual(parsePositionHistory(database.settings.get(POSITION_HISTORY_KEY)), list);
});

test('a pin is written to storage and read back', async () => {
  const database = createSettingsDatabase();
  await saveLastReadingPosition(database, { surahNumber: 36, ayahNumber: 12, pageNumber: 441 });
  await saveLastReadingPosition(database, { surahNumber: 55, ayahNumber: 1, pageNumber: 531 });

  const pinned = await togglePinnedReadingPosition(database, 36);
  assert.equal(pinned.find((item) => item.surahNumber === 36)?.pinned, true);

  const reloaded = await loadReadingPositionHistory(database);
  assert.equal(reloaded.find((item) => item.surahNumber === 36)?.pinned, true);

  const released = await togglePinnedReadingPosition(database, 36);
  assert.equal(released.every((item) => !item.pinned), true);
});

test('a place saved again keeps its pin', async () => {
  const database = createSettingsDatabase();
  await saveLastReadingPosition(database, { surahNumber: 36, ayahNumber: 12, pageNumber: 441 });
  await togglePinnedReadingPosition(database, 36);
  const list = await saveLastReadingPosition(database, {
    surahNumber: 36,
    ayahNumber: 20,
    pageNumber: 444,
  });
  assert.equal(list[0].pinned, true);
  assert.equal(list[0].ayahNumber, 20);
});
