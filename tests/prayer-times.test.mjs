import assert from 'node:assert/strict';
import test from 'node:test';

import {
  gregorianToHijri,
  hijriMonthLength,
  hijriToGregorian,
} from '../src/features/prayer/data/ummalqura.ts';
import {
  nextPrayer,
  nightTimes,
  prayerTimesForDay,
} from '../src/features/prayer/services/prayer-engine.ts';

const minutes = (date) => date.getHours() * 60 + date.getMinutes();

test('umm al-qura anchors match published dates', () => {
  // 1 Muharram 1448 was Tuesday 2026-06-16; 1 Ramadan 1448 is Monday 2027-02-08.
  assert.deepEqual(gregorianToHijri(new Date(2026, 5, 16)), { year: 1448, month: 1, day: 1 });
  assert.equal(hijriToGregorian(1448, 9, 1).toDateString(), new Date(2027, 1, 8).toDateString());
  assert.equal(hijriToGregorian(1448, 12, 9).toDateString(), new Date(2027, 4, 15).toDateString());
});

test('hijri month lengths stay within 29/30 days and years hold 354/355', () => {
  let yearDays = 0;
  for (let m = 1; m <= 12; m += 1) {
    const length = hijriMonthLength(1448, m);
    assert.ok(length === 29 || length === 30);
    yearDays += length;
  }
  assert.ok(yearDays === 354 || yearDays === 355);
});

test('round trip gregorian -> hijri -> gregorian', () => {
  const date = new Date(2026, 10, 28);
  const hijri = gregorianToHijri(date);
  assert.equal(hijriToGregorian(hijri.year, hijri.month, hijri.day).toDateString(), date.toDateString());
});

test('cairo prayer times are ordered and near known values', () => {
  const day = new Date(2026, 10, 28, 12);
  const t = prayerTimesForDay(day, 30.0444, 31.2357, 'egypt');
  assert.ok(t.fajr < t.sunrise && t.sunrise < t.dhuhr && t.dhuhr < t.asr && t.asr < t.maghrib && t.maghrib < t.isha);
  // Reference app for the same day: fajr 5:00, dhuhr 11:44, maghrib 4:55 pm.
  assert.ok(Math.abs(minutes(t.fajr) - 300) <= 3);
  assert.ok(Math.abs(minutes(t.dhuhr) - 704) <= 3);
  assert.ok(Math.abs(minutes(t.maghrib) - 1015) <= 3);
});

test('next prayer wraps to tomorrow fajr after isha', () => {
  const day = new Date(2026, 10, 28, 12);
  const today = prayerTimesForDay(day, 30.0444, 31.2357, 'egypt');
  const tomorrow = prayerTimesForDay(new Date(2026, 10, 29, 12), 30.0444, 31.2357, 'egypt');
  const late = new Date(2026, 10, 28, 21, 30);
  const upcoming = nextPrayer(late, today, tomorrow);
  assert.equal(upcoming.id, 'fajr');
  assert.equal(upcoming.at.toDateString(), tomorrow.fajr.toDateString());
  const night = nightTimes(today, tomorrow);
  assert.ok(night.midnight > today.maghrib && night.lastThird > night.midnight && night.lastThird < tomorrow.fajr);
});
