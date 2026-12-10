import assert from 'node:assert/strict';
import test from 'node:test';

import { getReciterPortrait } from '../src/features/quran/services/reciter-portraits.ts';

// The timed mushaf of محمد زاهر البارقي (timingId 901).
const BARQI_ID = -(100000 + 901);

test('البارقي has a photo of his own', () => {
  const portrait = getReciterPortrait(BARQI_ID);
  assert.ok(portrait);
  assert.equal(portrait.imageKey, 'muhammad-barqi');
  assert.equal(portrait.sourceUrl, 'https://www.youtube.com/channel/UCu2X1L13wrLCg8KltIY7N0A');
  assert.match(portrait.license, /owner/);
});

