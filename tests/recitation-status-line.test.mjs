/**
 * The line under the surah name is the only thing telling him the app heard the
 * tap. It must never be blank and never say something he does not use: the tap
 * is answered at once, the microphone is reported the moment audio flows, and
 * "looking for the place" is only said when there really is no place.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { recitationStatusLine } = await import('../src/features/recitation/status-line.ts');

const base = {
  listening: true,
  working: false,
  phrases: 0,
  transcriptions: 0,
  secondsHeard: 0,
  lastPhraseSeconds: 0,
  lastText: '',
  lastRoundTripMs: 0,
  position: null,
  status: 'searching',
  matched: 0,
  heard: 0,
  differences: 0,
  error: null,
};

test('the tap is answered before anything else happens', () => {
  assert.equal(recitationStatusLine(base, true), 'بجهز المحرك…');
});

test('audio flowing is reported at once, without waiting for a verdict', () => {
  const line = recitationStatusLine({ ...base, secondsHeard: 0.4 }, false);
  assert.equal(line, 'بسمعك…');
  assert.notEqual(line, 'أبحث عن الموضع…', 'he has not been misplaced: nothing has been judged yet');
});

test('the place is only searched for after something was heard and could not be placed', () => {
  const line = recitationStatusLine({ ...base, secondsHeard: 3, transcriptions: 2 }, false);
  assert.equal(line, 'أبحث عن الموضع…');
});

test('a kept place shows the counts, never a warning', () => {
  const at = { surahNumber: 2, ayahNumber: 2, position: 3, cursor: 10 };
  for (const status of ['following', 'uncertain']) {
    const line = recitationStatusLine(
      { ...base, status, position: at, matched: 7, heard: 8, differences: 1, secondsHeard: 9 },
      false,
    );
    assert.equal(line, 'مطابق ٧ · فروق ١', status);
  }
});

test('the decode time of the last phrase is in the line, in seconds', () => {
  const line = recitationStatusLine({ ...base, working: true, lastRoundTripMs: 1420 }, false);
  assert.equal(line, 'جارٍ التصحيح… · ١٫٤ ث');
});

test('the start of a session shows what the engine is running on, once', () => {
  const line = recitationStatusLine({ ...base, secondsHeard: 0.5 }, false, '٤ خيوط · CPU');
  assert.equal(line, 'بسمعك… · ٤ خيوط · CPU');
  // Once something has been judged, the readout is the decode time, not the setup.
  const later = recitationStatusLine(
    { ...base, status: 'following', position: { surahNumber: 2, ayahNumber: 2, position: 1, cursor: 9 }, matched: 5, heard: 5, transcriptions: 1, lastRoundTripMs: 900 },
    false,
    '٤ خيوط · CPU',
  );
  assert.equal(later, 'مطابق ٥ · فروق ٠ · ٠٫٩ ث');
});
