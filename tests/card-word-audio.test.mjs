import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { cardWordKey } from '../src/features/reader/data/card-word-audio.ts';
import { quranContentProvider } from '../src/features/quran/services/content-provider.ts';

const HAFS_SHUBA_DIFF = JSON.parse(
  readFileSync(new URL('../assets/shuba/hafs-shuba-diff.json', import.meta.url), 'utf8'),
).items;

test('the two buttons of one card never share a state', () => {
  const word = { surahNumber: 40, ayahNumber: 1, position: 1 };
  const hafs = cardWordKey({ reading: 'hafs', ...word });
  const shuba = cardWordKey({ reading: 'shuba', ...word });
  assert.notEqual(hafs, shuba);
  assert.equal(hafs, 'hafs:40:1:1');
  assert.equal(shuba, 'shuba:40:1:1');
});

test('the حفص button plays the word clip the page itself plays', () => {
  // The word of غافر 40:1, the one in the card the reader sent.
  assert.equal(
    quranContentProvider.getWordAudioUrlForPosition(40, 1, 1),
    'https://audio.qurancdn.com/wbw/040_001_001.mp3',
  );
  assert.equal(
    quranContentProvider.getWordAudioUrlForPosition(2, 67, 13),
    'https://audio.qurancdn.com/wbw/002_067_013.mp3',
  );
});

test('every marked word resolves to a clip under its own page position', () => {
  let checked = 0;
  for (const [ref, positions] of Object.entries(HAFS_SHUBA_DIFF)) {
    const [surahNumber, ayahNumber] = ref.split(':').map(Number);
    for (const position of Object.keys(positions).map(Number)) {
      const url = quranContentProvider.getWordAudioUrlForPosition(
        surahNumber,
        ayahNumber,
        position,
      );
      const name = url.slice(url.indexOf('/wbw/') + 1);
      assert.equal(
        name,
        `wbw/${String(surahNumber).padStart(3, '0')}_${String(ayahNumber).padStart(3, '0')}_${String(position).padStart(3, '0')}.mp3`,
        `${ref}:${position}`,
      );
      checked += 1;
    }
  }
  assert.equal(checked, 466, 'all 466 marked words are addressed');
});
