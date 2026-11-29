import type { SQLiteDatabase } from 'expo-sqlite';

import { DOWNLOADABLE_VOICES } from '@/features/prayer/data/adhan-voices';
import {
  downloadVoice,
  isVoiceDownloaded,
  refreshDownloadedVoices,
} from '@/features/prayer/services/adhan-voice-files';

const KEY = 'adhan.voices.lastFailedTry';
/** After a failed try, wait this long before the next one so a bad connection is not hammered. */
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;

let running = false;

/**
 * Quietly downloads every adhan voice that is not on the phone yet, one file at a time
 * (28 files, about 10 MB in all). Files already complete are skipped, so nothing is fetched
 * twice; a half-downloaded file is simply fetched again (each is under 0.6 MB). It stops at
 * the first failure and tries again the next time the app opens, after the wait above.
 * The phone's network type is not checked: no network-info module is in the app.
 */
export async function downloadMissingVoices(database: SQLiteDatabase): Promise<void> {
  if (running) {
    return;
  }
  running = true;
  try {
    refreshDownloadedVoices();
    const missing = DOWNLOADABLE_VOICES.filter((voice) => !isVoiceDownloaded(voice.id));
    if (missing.length === 0) {
      return;
    }
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      KEY,
    );
    const lastFailed = row ? Number(row.value) : 0;
    if (lastFailed > 0 && Date.now() - lastFailed < RETRY_AFTER_MS) {
      return;
    }
    for (const voice of missing) {
      try {
        await downloadVoice(voice);
      } catch {
        await database.runAsync(
          `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          KEY,
          String(Date.now()),
          new Date().toISOString(),
        );
        return;
      }
    }
  } finally {
    running = false;
  }
}
