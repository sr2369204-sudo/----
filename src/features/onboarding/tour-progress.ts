import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Which chapters of the intro tour he has already finished. Kept in the app's
 * own `app_settings` table, next to the rest of the preferences, so it stays on
 * the device and travels with the app's data.
 */
const SETTINGS_KEY = 'onboarding.tour.seen';
const STARTED_KEY = 'onboarding.tour.started';
/**
 * The chapter he is in the middle of, and the step he had reached. Walking away
 * from a chapter (opening a tile, closing the app) is not finishing it, so this
 * is what lets the journey pick up where he left off instead of counting a
 * half-seen chapter as done.
 */
const CURRENT_KEY = 'onboarding.tour.current';
/**
 * Which build of the tour this device has seen. Bump it when the tour changes
 * enough that everyone should walk it again: the old "seen" chapters are then
 * forgotten once, on the first launch after the update.
 */
const VERSION_KEY = 'onboarding.tour.version';
const TOUR_VERSION = '3';

let database: SQLiteDatabase | null = null;
let cache: string[] | null = null;

export function setTourDatabase(value: SQLiteDatabase | null): void {
  database = value;
  cache = null;
}

export async function loadSeenChapters(): Promise<string[]> {
  if (cache) {
    return cache;
  }
  if (!database) {
    return [];
  }
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      SETTINGS_KEY,
    );
    const parsed: unknown = row?.value ? JSON.parse(row.value) : [];
    cache = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch (error) {
    console.error('تعذر قراءة تقدم الجولة.', error);
    cache = [];
  }
  return cache;
}

async function writeSeen(chapters: string[]): Promise<void> {
  cache = chapters;
  if (!database) {
    return;
  }
  try {
    await database.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      SETTINGS_KEY,
      JSON.stringify(chapters),
      new Date().toISOString(),
    );
  } catch (error) {
    console.error('تعذر حفظ تقدم الجولة.', error);
  }
}

export async function markChapterSeen(chapter: string): Promise<void> {
  const seen = await loadSeenChapters();
  if (seen.includes(chapter)) {
    return;
  }
  await writeSeen([...seen, chapter]);
}

export async function clearSeenChapters(): Promise<void> {
  await writeSeen([]);
}

/**
 * Whether the journey has ever been started. It is what stops the tour from
 * arming itself again on every later launch: once he has seen it, or walked
 * away from it, opening the app is just opening the app.
 */
export async function hasTourStarted(): Promise<boolean> {
  if (!database) {
    return false;
  }
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      STARTED_KEY,
    );
    return row?.value === '1';
  } catch {
    return false;
  }
}

export async function markTourStarted(): Promise<void> {
  if (!database) {
    return;
  }
  try {
    await database.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      STARTED_KEY,
      '1',
      new Date().toISOString(),
    );
  } catch (error) {
    console.error('تعذر حفظ بداية الجولة.', error);
  }
}

export type TourCheckpoint = { chapter: string; step: number };

export async function loadCheckpoint(): Promise<TourCheckpoint | null> {
  if (!database) {
    return null;
  }
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      CURRENT_KEY,
    );
    if (!row?.value) {
      return null;
    }
    const parsed: unknown = JSON.parse(row.value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as TourCheckpoint).chapter === 'string' &&
      typeof (parsed as TourCheckpoint).step === 'number'
    ) {
      return parsed as TourCheckpoint;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveCheckpoint(checkpoint: TourCheckpoint | null): Promise<void> {
  if (!database) {
    return;
  }
  try {
    await database.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      CURRENT_KEY,
      JSON.stringify(checkpoint),
      new Date().toISOString(),
    );
  } catch (error) {
    console.error('تعذر حفظ موضع الجولة.', error);
  }
}

/**
 * True when this build of the tour has not run on this device yet, and clears
 * the record of the previous one so the new tour starts from the top. Without
 * this, a device that had already seen (or half-seen) the old tour would never
 * see the new one.
 */
export async function takeTourReset(): Promise<boolean> {
  if (!database) {
    return false;
  }
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      VERSION_KEY,
    );
    if (row?.value === TOUR_VERSION) {
      return false;
    }
    await database.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      VERSION_KEY,
      TOUR_VERSION,
      new Date().toISOString(),
    );
    await writeSeen([]);
    await database.runAsync('DELETE FROM app_settings WHERE key IN (?, ?)', STARTED_KEY, CURRENT_KEY);
    return true;
  } catch (error) {
    console.error('تعذر تهيئة جولة جديدة.', error);
    return false;
  }
}
