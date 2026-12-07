import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * The riwayat the app can read.
 *
 * Every screen in the app is built on Hafs: the page glyphs, the tajweed
 * colours, the tasmi3 checks and the word meanings all come from Hafs data.
 * Shuba is a separate reading with its own text, its own page division and its
 * own font, so it gets its own reader rather than a switch inside the Hafs one.
 */
export type Riwaya = 'hafs' | 'shuba';

export const RIWAYA_OPTIONS: { value: Riwaya; label: string; caption: string }[] = [
  { value: 'hafs', label: 'حفص عن عاصم', caption: 'المصحف الحالي، مع التجويد والتسميع ومعاني الكلمات' },
  { value: 'shuba', label: 'شعبة عن عاصم', caption: 'نص شعبة وصفحه المطبوعة، بدون تجويد أو تسميع' },
];

const RIWAYA_KEY = 'reader.riwaya';

export function parseRiwaya(value: string | null | undefined): Riwaya {
  return value === 'shuba' ? 'shuba' : 'hafs';
}

export async function loadRiwaya(database: SQLiteDatabase): Promise<Riwaya> {
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    RIWAYA_KEY,
  );
  return parseRiwaya(row?.value);
}

export async function saveRiwaya(database: SQLiteDatabase, riwaya: Riwaya): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    RIWAYA_KEY,
    riwaya,
    new Date().toISOString(),
  );
}
