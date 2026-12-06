import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

/** Where the developer switch is remembered, in the app's own settings table. */
export const TASMI3_DIAGNOSTICS_KEY = 'quranlab.tasmi3Diagnostics';

/**
 * The code that reveals the developer section in the settings screen.
 *
 * It is a UI gate, not a password: it keeps the diagnostic box out of a normal
 * reader's way, and nothing is protected by it.
 */
export const DEVELOPER_CODE = '0111';

type Tasmi3DevState = {
  /** Whether the take's diagnostic box is shown. Null until it has been read. */
  diagnostics: boolean | null;
  hydrated: boolean;
  setDiagnostics: (on: boolean) => void;
  hydrate: (database: SQLiteDatabase) => Promise<void>;
};

let database: SQLiteDatabase | null = null;

/**
 * The developer switch for the tasmi3 take. It is off for everyone until it is
 * turned on in the settings screen, and the choice outlives the session because
 * it is written to the app's settings table.
 */
export const useTasmi3DevStore = create<Tasmi3DevState>((set, get) => ({
  diagnostics: null,
  hydrated: false,
  hydrate: async (db) => {
    database = db;
    if (get().hydrated) return;
    try {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        TASMI3_DIAGNOSTICS_KEY,
      );
      set({ diagnostics: row?.value === 'on', hydrated: true });
    } catch {
      set({ diagnostics: false, hydrated: true });
    }
  },
  setDiagnostics: (on) => {
    set({ diagnostics: on, hydrated: true });
    const db = database;
    if (!db) return;
    void db
      .runAsync(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        TASMI3_DIAGNOSTICS_KEY,
        on ? 'on' : 'off',
        new Date().toISOString(),
      )
      .catch(() => undefined);
  },
}));
