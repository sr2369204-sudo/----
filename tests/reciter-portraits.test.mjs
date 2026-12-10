import assert from 'node:assert/strict';
import test from 'node:test';

import { getReciterPortrait } from '../src/features/quran/services/reciter-portraits.ts';

// The timed mushaf of محمد زاهر البارقي (timingId 901) and the Haram prayers of
// ماهر المعيقلي, the two reciters the app's reciter list gained last.
const BARQI_ID = -(100000 + 901);
// The whole-surah murattal of محمد عبادة (timingId 902).
const IBADA_ID = -(100000 + 902);
const HARAM_ID = -(300000 + 1);

test('البارقي has a photo of his own', () => {
  const portrait = getReciterPortrait(BARQI_ID);
  assert.ok(portrait);
  assert.equal(portrait.imageKey, 'muhammad-barqi');
  assert.equal(portrait.sourceUrl, 'https://www.youtube.com/channel/UCu2X1L13wrLCg8KltIY7N0A');
  assert.match(portrait.license, /owner/);
});

test('محمد عبادة has a photo of his own', () => {
  const portrait = getReciterPortrait(IBADA_ID);
  assert.ok(portrait);
  assert.equal(portrait.imageKey, 'muhammad-obada');
  assert.equal(
    portrait.sourceUrl,
    'https://www.tvquran.com/ar/scholar/371/profile/%D9%85%D8%AD%D9%85%D8%AF-%D8%B9%D8%A8%D8%A7%D8%AF%D8%A9',
  );
  assert.match(portrait.license, /owner/);
});

test('the Haram prayers borrow Maher\'s CC0 photo, the same man', () => {
  const portrait = getReciterPortrait(HARAM_ID);
  assert.ok(portrait);
  assert.equal(portrait.imageKey, 'maher-muaiqly');
  assert.equal(portrait.license, 'CC0');
});
