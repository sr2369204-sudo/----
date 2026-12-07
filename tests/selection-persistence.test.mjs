import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SELECTION_KEY,
  loadSelection,
  parseSelection,
  saveSelection,
  selectionCoversAyah,
  serializeSelection,
} from '../src/features/reader/services/selection-persistence.ts';

function createSettingsDatabase(initialSettings = new Map()) {
  const settings = new Map(initialSettings);
  return {
    settings,
    async getFirstAsync(_sql, key) {
      const value = settings.get(key);
      return value === undefined ? null : { value };
    },
    async runAsync(sql, ...params) {
      if (sql.includes('DELETE')) {
        settings.delete(params[0]);
        return;
      }
      settings.set(params[0], params[1]);
    },
  };
}

function ayah(surahNumber, ayahNumber, text = `ayah ${surahNumber}:${ayahNumber}`) {
  return {
    surahNumber,
    ayahNumber,
    tajweedText: text,
    words: [
      {
        id: `${surahNumber}:${ayahNumber}:1`,
        position: 1,
        textUthmani: text,
        audioUrl: null,
        translationText: null,
      },
    ],
  };
}

const rangeSelection = {
  type: 'range',
  surahNumber: 2,
  ayahs: [ayah(2, 255), ayah(2, 256)],
  startAyah: 255,
  endAyah: 256,
  presentation: 'full',
};

const ayahSelection = {
  type: 'ayah',
  surahNumber: 18,
  ayah: ayah(18, 10),
  presentation: 'compact',
};

test('a selection comes back exactly as it was stored', () => {
  assert.deepEqual(parseSelection(serializeSelection(rangeSelection)), rangeSelection);
  assert.deepEqual(parseSelection(serializeSelection(ayahSelection)), ayahSelection);
});

test('a stored selection survives a restart through the settings table', async () => {
  const database = createSettingsDatabase();

  await saveSelection(database, rangeSelection);
  assert.deepEqual(await loadSelection(database), rangeSelection);

  // A fresh reader on the same database sees the same selection.
  const reopened = createSettingsDatabase(database.settings);
  assert.deepEqual(await loadSelection(reopened), rangeSelection);
});

test('clearing the selection removes it instead of storing an empty one', async () => {
  const database = createSettingsDatabase(new Map([[SELECTION_KEY, serializeSelection(rangeSelection)]]));

  await saveSelection(database, null);

  assert.equal(database.settings.has(SELECTION_KEY), false);
  assert.equal(await loadSelection(database), null);
});

test('nothing stored means no selection', async () => {
  assert.equal(await loadSelection(createSettingsDatabase()), null);
  assert.equal(parseSelection(null), null);
  assert.equal(parseSelection(''), null);
});

test('a document that is not a selection is ignored', () => {
  assert.equal(parseSelection('{'), null);
  assert.equal(parseSelection('null'), null);
  assert.equal(parseSelection('[]'), null);
  // Written by a different feature, or by an older format.
  assert.equal(parseSelection(JSON.stringify({ format: 'something-else', selection: ayahSelection })), null);
  assert.equal(parseSelection(JSON.stringify({ selection: ayahSelection })), null);
});

test('a malformed selection is ignored rather than shown', () => {
  const cases = [
    { ...ayahSelection, surahNumber: 0 },
    { ...ayahSelection, surahNumber: 115 },
    { ...ayahSelection, presentation: 'huge' },
    { ...ayahSelection, ayah: { ...ayah(18, 10), words: [{ id: 5 }] } },
    { ...rangeSelection, startAyah: 256, endAyah: 255 },
    { ...rangeSelection, ayahs: [] },
    { type: 'range', surahNumber: 2, ayahs: [ayah(2, 255)], startAyah: 255, presentation: 'full' },
    { type: 'unknown', surahNumber: 2, presentation: 'full' },
  ];

  for (const broken of cases) {
    assert.equal(parseSelection(serializeSelection(broken)), null);
  }
});

test('the selection belongs to the page that carries its ayahs', () => {
  // The rub' is on the page it was picked from.
  assert.equal(selectionCoversAyah(rangeSelection, 2, 255), true);
  assert.equal(selectionCoversAyah(rangeSelection, 2, 256), true);

  // Turning away from that page leaves the selection stored but off-page.
  assert.equal(selectionCoversAyah(rangeSelection, 2, 257), false);
  assert.equal(selectionCoversAyah(rangeSelection, 3, 255), false);
  assert.equal(selectionCoversAyah(ayahSelection, 18, 10), true);
  assert.equal(selectionCoversAyah(ayahSelection, 18, 11), false);
});
