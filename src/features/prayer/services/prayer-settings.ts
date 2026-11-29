import type { SQLiteDatabase } from 'expo-sqlite';

import { cityById, DEFAULT_CITY_ID, type PrayerCity } from '@/features/prayer/data/cities';

const CITY_KEY = 'prayer.city';
const AUTO_KEY = 'prayer.auto';
export const AUTO_CITY_ID = 'auto';

/** The city the user picked for prayer times; Cairo until they choose one. */
export async function loadPrayerCity(database: SQLiteDatabase): Promise<PrayerCity> {
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      CITY_KEY,
    );
    if (row?.value === AUTO_CITY_ID) {
      const auto = await database.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        AUTO_KEY,
      );
      if (auto) {
        return JSON.parse(auto.value) as PrayerCity;
      }
    }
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

/** Remember the GPS-derived place and make it the active one. */
export async function savePrayerAutoCity(database: SQLiteDatabase, city: PrayerCity): Promise<void> {
  const now = new Date().toISOString();
  const upsert = `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
  await database.runAsync(upsert, AUTO_KEY, JSON.stringify(city), now);
  await database.runAsync(upsert, CITY_KEY, AUTO_CITY_ID, now);
}
