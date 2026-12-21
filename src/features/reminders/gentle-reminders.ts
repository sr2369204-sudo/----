/**
 * A gentle in-app reminder every five minutes while the app is in use:
 * a small card slides in, rests a few seconds, and leaves on its own.
 * It never touches the system notifications — inside the app only.
 */

/** How often a reminder appears while the app is open and in front. */
export const GENTLE_REMINDER_INTERVAL_MS = 5 * 60 * 1000;

/** How long each reminder stays before it slides away by itself. */
export const GENTLE_REMINDER_VISIBLE_MS = 6000;

/** When a reminder falls due behind a dialog, retry after this pause. */
export const GENTLE_REMINDER_RETRY_MS = 30 * 1000;

/** Where the on/off choice is remembered, in the app's settings table. */
export const GENTLE_REMINDER_SETTING_KEY = 'reminders.gentle.enabled';

/**
 * Five phrases, in rotation — exactly the five he settled on: the prayer on
 * the Prophet ﷺ, the dua for his father, and three short adhkar.
 */
export const GENTLE_REMINDER_PHRASES: readonly string[] = [
  'صلِّ على محمد ﷺ',
  'اللهم ارحم أبي واغفر له، واجعل قبره روضةً من رياض الجنة',
  'لا حول ولا قوة إلا بالله',
  'سبحان الله وبحمده',
  'أستغفر الله العظيم',
];

/** The phrase for the nth reminder shown; wraps around the list. */
export function gentleReminderPhrase(index: number): string {
  const count = GENTLE_REMINDER_PHRASES.length;
  const wrapped = ((index % count) + count) % count;
  return GENTLE_REMINDER_PHRASES[wrapped];
}

/**
 * The stored choice. On by default — he asked for it — and only an explicit
 * stored "off" turns it off, so a missing or unreadable value keeps it on.
 */
export function gentleReminderEnabledFromSetting(value: string | undefined): boolean {
  return value !== 'off';
}
