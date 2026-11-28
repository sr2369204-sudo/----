import type { SQLiteDatabase } from 'expo-sqlite';

import { cityById, DEFAULT_CITY_ID, type PrayerCity } from '@/features/prayer/data/cities';

const CITY_KEY = 'prayer.city';

/** The city the user picked for prayer times; Cairo until they choose one. */
export async function loadPrayerCity(database: SQLiteDatabase): Promise<PrayerCity> {
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      CITY_KEY,
    );
    return cityById(row?.value ?? DEFAULT_CITY_ID);
  } catch {
    return cityById(DEFAULT_CITY_ID);
  }
}

export async function savePrayerCity(database: SQLiteDatabase, cityId: string): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    CITY_KEY,
    cityId,
    new Date().toISOString(),
  );
}
