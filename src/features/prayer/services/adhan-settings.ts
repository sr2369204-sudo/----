import type { SQLiteDatabase } from 'expo-sqlite';

import {
  defaultImageGroups,
  imageIdsForPrayer,
  parseImageGroups,
  type ImageGroupSettings,
} from '@/features/prayer/services/adhan-image-groups';
import { DOWNLOADABLE_VOICES } from '@/features/prayer/data/adhan-voices';
import {
  ADHAN_IMAGES,
  DEFAULT_MUEZZIN,
  MUEZZINS,
  type MuezzinId,
} from '@/features/prayer/data/adhan-media';

export const ADHAN_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type AdhanPrayerId = (typeof ADHAN_PRAYERS)[number];

export type AdhanSettings = ImageGroupSettings & {
  enabled: boolean;
  /** Default voice, used for any prayer without its own choice. */
  muezzin: MuezzinId;
  /** Voice chosen per prayer. */
  prayerMuezzin: Partial<Record<AdhanPrayerId, MuezzinId>>;
  prayers: Record<AdhanPrayerId, boolean>;
};

const KEY = 'adhan.settings';

function isKnownVoice(id: unknown): boolean {
  return (
    MUEZZINS.some((entry) => entry.id === id) || DOWNLOADABLE_VOICES.some((entry) => entry.id === id)
  );
}

export const DEFAULT_ADHAN_SETTINGS: AdhanSettings = {
  enabled: false,
  muezzin: DEFAULT_MUEZZIN,
  prayerMuezzin: {},
  prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
  ...defaultImageGroups(),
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
      muezzin: isKnownVoice(saved.muezzin)
        ? (saved.muezzin as MuezzinId)
        : DEFAULT_MUEZZIN,
      prayerMuezzin: Object.fromEntries(
        Object.entries(saved.prayerMuezzin ?? {}).filter(([prayer, id]) =>
          (ADHAN_PRAYERS as readonly string[]).includes(prayer) && isKnownVoice(id),
        ),
      ) as AdhanSettings['prayerMuezzin'],
      prayers: { ...DEFAULT_ADHAN_SETTINGS.prayers, ...(saved.prayers ?? {}) },
      ...parseImageGroups(saved, ADHAN_IMAGES.map((image) => image.id)),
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

/** Photos for a prayer, in the order of its group. Never empty. */
export function visibleImages(settings: AdhanSettings, prayer?: string | null) {
  const ids = imageIdsForPrayer(
    settings,
    prayer,
    ADHAN_IMAGES.map((image) => image.id),
  );
  const shown = ids.flatMap((id) => ADHAN_IMAGES.filter((image) => image.id === id));
  return shown.length > 0 ? shown : ADHAN_IMAGES;
}

/** The voice for one prayer: its own choice, else the default voice. */
export function muezzinIdFor(settings: AdhanSettings, prayer: string | null | undefined): MuezzinId {
  const own = prayer ? settings.prayerMuezzin[prayer as AdhanPrayerId] : undefined;
  return own ?? settings.muezzin;
}
