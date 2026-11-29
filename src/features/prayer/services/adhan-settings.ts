import type { SQLiteDatabase } from 'expo-sqlite';

import {
  ADHAN_IMAGES,
  DEFAULT_MUEZZIN,
  MUEZZINS,
  type MuezzinId,
} from '@/features/prayer/data/adhan-media';

export const ADHAN_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type AdhanPrayerId = (typeof ADHAN_PRAYERS)[number];

export type AdhanSettings = {
  enabled: boolean;
  muezzin: MuezzinId;
  prayers: Record<AdhanPrayerId, boolean>;
  /** Photos the user hid from the adhan screen. */
  hiddenImages: string[];
};

const KEY = 'adhan.settings';

export const DEFAULT_ADHAN_SETTINGS: AdhanSettings = {
  enabled: false,
  muezzin: DEFAULT_MUEZZIN,
  prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
  hiddenImages: [],
};

export async function loadAdhanSettings(database: SQLiteDatabase): Promise<AdhanSettings> {
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      KEY,
    );
    if (!row) {
      return DEFAULT_ADHAN_SETTINGS;
    }
    const saved = JSON.parse(row.value) as Partial<AdhanSettings>;
    return {
      enabled: saved.enabled === true,
      muezzin: MUEZZINS.some((entry) => entry.id === saved.muezzin)
        ? (saved.muezzin as MuezzinId)
        : DEFAULT_MUEZZIN,
      prayers: { ...DEFAULT_ADHAN_SETTINGS.prayers, ...(saved.prayers ?? {}) },
      hiddenImages: Array.isArray(saved.hiddenImages) ? saved.hiddenImages : [],
    };
  } catch {
    return DEFAULT_ADHAN_SETTINGS;
  }
}

export async function saveAdhanSettings(
  database: SQLiteDatabase,
  settings: AdhanSettings,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    KEY,
    JSON.stringify(settings),
    new Date().toISOString(),
  );
}

/** Photos that may appear: all of them minus the hidden ones, never empty. */
export function visibleImages(settings: AdhanSettings) {
  const shown = ADHAN_IMAGES.filter((image) => !settings.hiddenImages.includes(image.id));
  return shown.length > 0 ? shown : ADHAN_IMAGES;
}
