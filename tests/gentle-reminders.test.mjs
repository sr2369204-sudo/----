import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GENTLE_REMINDER_INTERVAL_MS,
  GENTLE_REMINDER_PHRASES,
  GENTLE_REMINDER_VISIBLE_MS,
  gentleReminderEnabledFromSetting,
  gentleReminderPhrase,
} from '../src/features/reminders/gentle-reminders.ts';

test('the reminder comes every five minutes and leaves on its own', () => {
  assert.equal(GENTLE_REMINDER_INTERVAL_MS, 5 * 60 * 1000);
  assert.ok(GENTLE_REMINDER_VISIBLE_MS > 0 && GENTLE_REMINDER_VISIBLE_MS < 15_000);
});

test('exactly five phrases, the ones he settled on, in rotation', () => {
  assert.deepEqual([...GENTLE_REMINDER_PHRASES], [
    'صلِّ على محمد ﷺ',
    'اللهم ارحم أبي واغفر له، واجعل قبره روضةً من رياض الجنة',
    'لا حول ولا قوة إلا بالله',
    'سبحان الله وبحمده',
    'أستغفر الله العظيم',
  ]);
});

test('phrases rotate without repeating back to back and wrap around', () => {
  const count = GENTLE_REMINDER_PHRASES.length;
  for (let index = 0; index < count * 2; index += 1) {
    assert.notEqual(gentleReminderPhrase(index), gentleReminderPhrase(index + 1));
  }
  assert.equal(gentleReminderPhrase(count), gentleReminderPhrase(0));
  assert.equal(gentleReminderPhrase(-1), GENTLE_REMINDER_PHRASES[count - 1]);
});

test('on by default; only an explicit stored off turns it off', () => {
  assert.equal(gentleReminderEnabledFromSetting(undefined), true);
  assert.equal(gentleReminderEnabledFromSetting('on'), true);
  assert.equal(gentleReminderEnabledFromSetting('off'), false);
  assert.equal(gentleReminderEnabledFromSetting('anything-else'), true);
});
