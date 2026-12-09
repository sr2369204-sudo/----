import assert from 'node:assert/strict';
import test from 'node:test';

import { haramPrayerFileName } from '../src/features/reader/services/haram-prayer-file.ts';

const MAGHRIB =
  'https://archive.org/download/January182011MakkahMaghrib/SheikhMuayqali_Maghrib_1-18-11.mp3';

test('a prayer keeps the recording it belongs to in its stored name', () => {
  assert.equal(
    haramPrayerFileName(MAGHRIB),
    'prayer-January182011MakkahMaghrib-SheikhMuayqali_Maghrib_1-18-11.mp3',
  );
});

test('every ayah inside one prayer lands on the same stored file', () => {
  const second = haramPrayerFileName(MAGHRIB);
  assert.equal(haramPrayerFileName(MAGHRIB), second);
  assert.equal(
    haramPrayerFileName(`${MAGHRIB}?download=1`),
    second,
    'a query string does not make a second copy',
  );
});

test('the mirror and archive.org names for one prayer match', () => {
  assert.equal(
    haramPrayerFileName(
      'https://pub-68b93951043e414c8170c0b135f09879.r2.dev/haram/January182011MakkahMaghrib/SheikhMuayqali_Maghrib_1-18-11.mp3',
    ),
    haramPrayerFileName(MAGHRIB),
  );
});

test('an encoded name is decoded, then folded to characters a file system takes', () => {
  assert.equal(
    haramPrayerFileName(
      'https://archive.org/download/November42021MakkahFajr/SheikhMu%27ayqali_Fajr_11-4-21.mp3',
    ),
    'prayer-November42021MakkahFajr-SheikhMu_ayqali_Fajr_11-4-21.mp3',
  );
  assert.equal(
    haramPrayerFileName('https://archive.org/download/Item/40%20%D8%B3%D9%88%D8%B1%D8%A9.ogg'),
    'prayer-Item-40.ogg',
    'spaces and Arabic fold to underscores, and the format is kept',
  );
});

test('an ogg prayer stays ogg', () => {
  assert.equal(
    haramPrayerFileName('https://archive.org/download/April102010Makkahisha/SheikhMuayqali_Isha_4-10-1-0.ogg'),
    'prayer-April102010Makkahisha-SheikhMuayqali_Isha_4-10-1-0.ogg',
  );
});

test('a name is never longer than a file system takes', () => {
  const long = `https://archive.org/download/Item/${'a'.repeat(400)}.mp3`;
  const name = haramPrayerFileName(long);
  assert.ok(name);
  assert.ok(name.length <= 125, `name is ${name.length} characters`);
  assert.ok(name.endsWith('.mp3'));
});

test('a url with nothing to name it by answers null', () => {
  assert.equal(haramPrayerFileName(''), null);
  assert.equal(haramPrayerFileName('https://archive.org/download/'), null);
  assert.equal(haramPrayerFileName('SheikhMuayqali_Maghrib_1-18-11.mp3'), null);
});
