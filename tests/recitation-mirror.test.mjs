import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONFIGURED_MIRROR,
  archiveItemKey,
  baseMirrorResolver,
  configuredMirrorResolver,
  flattenKey,
  githubMirrorResolver,
  mirrorUrlFor,
  preferMirror,
  setMirrorResolver,
} from '../src/features/quran/services/recitation-mirror.ts';

const BARQI_40 =
  'https://archive.org/download/002-1446/040%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%BA%D8%A7%D9%81%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3';
const BARQI_2 = 'https://archive.org/download/002-1446/002.mp3';
const HARAM_PRAYER =
  'https://archive.org/download/January182011MakkahMaghrib/SheikhMuayqali_Maghrib_1-18-11.mp3';

test('every Barqi surah becomes one stable key by its number', () => {
  assert.equal(archiveItemKey(BARQI_40), 'barqi/040.mp3');
  assert.equal(archiveItemKey(BARQI_2), 'barqi/002.mp3', 'the plain-named file too');
});

test('a Haram prayer keeps its folder and file name', () => {
  assert.equal(
    archiveItemKey(HARAM_PRAYER),
    'haram/January182011MakkahMaghrib/SheikhMuayqali_Maghrib_1-18-11.mp3',
  );
});

test('anything that is not an archive download link has no key', () => {
  assert.equal(archiveItemKey('https://everyayah.com/data/x/040012.mp3'), null);
  assert.equal(archiveItemKey('file:///documents/recitations/1/40-0.mp3'), null);
  assert.equal(archiveItemKey('https://archive.org/download/'), null);
});

test('a flat host gets a key without slashes', () => {
  assert.equal(flattenKey('barqi/040.mp3'), 'barqi__040.mp3');
  assert.equal(flattenKey(archiveItemKey(HARAM_PRAYER)), 'haram__January182011MakkahMaghrib__SheikhMuayqali_Maghrib_1-18-11.mp3');
});

test('the configured mirror serves the audio and archive.org stays the fallback', () => {
  assert.ok(CONFIGURED_MIRROR, 'a mirror is configured');
  assert.equal(CONFIGURED_MIRROR.kind, 'base');
  const base = CONFIGURED_MIRROR.baseUrl;
  assert.equal(mirrorUrlFor(BARQI_40), `${base}/barqi/040.mp3`);
  assert.equal(preferMirror(BARQI_40), `${base}/barqi/040.mp3`);
  assert.equal(
    mirrorUrlFor(HARAM_PRAYER),
    `${base}/haram/January182011MakkahMaghrib/SheikhMuayqali_Maghrib_1-18-11.mp3`,
    'the Haram prayers are on the mirror under their own folder',
  );
  assert.equal(
    preferMirror('https://everyayah.com/data/x/040012.mp3'),
    'https://everyayah.com/data/x/040012.mp3',
    'a file with no mirror keeps its own URL',
  );
});

test('with no mirror configured the app keeps using archive.org', () => {
  setMirrorResolver(null);
  try {
    assert.equal(mirrorUrlFor(BARQI_40), null);
    assert.equal(preferMirror(BARQI_40), BARQI_40);
  } finally {
    setMirrorResolver(configuredMirrorResolver());
  }
  assert.equal(preferMirror(BARQI_40), `${CONFIGURED_MIRROR.baseUrl}/barqi/040.mp3`, 'and the mirror comes back');
});

test('a bucket-style mirror puts the key under its base', () => {
  const resolve = baseMirrorResolver('https://audio.example.com/mushaf');
  assert.equal(resolve(BARQI_40), 'https://audio.example.com/mushaf/barqi/040.mp3');
  assert.equal(baseMirrorResolver('https://audio.example.com/mushaf/')(BARQI_40), 'https://audio.example.com/mushaf/barqi/040.mp3');
  assert.equal(resolve('https://everyayah.com/data/x/040012.mp3'), null);
});

test('a release-style mirror serves one flat asset per file', () => {
  const resolve = githubMirrorResolver('owner', 'repo', 'audio-v1');
  assert.equal(
    resolve(BARQI_40),
    'https://github.com/owner/repo/releases/download/audio-v1/barqi__040.mp3',
  );
});

test('pointing the app at a mirror changes both the download and the playback URL', () => {
  setMirrorResolver(baseMirrorResolver('https://audio.example.com/mushaf'));
  try {
    assert.equal(mirrorUrlFor(BARQI_40), 'https://audio.example.com/mushaf/barqi/040.mp3');
    assert.equal(preferMirror(BARQI_40), 'https://audio.example.com/mushaf/barqi/040.mp3');
    assert.equal(
      preferMirror('https://everyayah.com/data/x/040012.mp3'),
      'https://everyayah.com/data/x/040012.mp3',
      'a file with no mirror keeps its own URL',
    );
  } finally {
    setMirrorResolver(null);
  }
  assert.equal(preferMirror(BARQI_40), BARQI_40, 'and switching back restores archive.org');
});
