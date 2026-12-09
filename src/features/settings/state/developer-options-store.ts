import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

/**
 * Where the developer options are remembered, in the app's own settings table.
 * One key per switch, so a new switch never has to read the old one back.
 */
export const HARAM_RECITER_KEY = 'developer.haramReciter';

type DeveloperOptionsState = {
  /**
   * Whether the Haram reciter (ماهر المعيقلي، تسجيلات الحرم) is offered in the
   * reciter lists. Off for everyone until it is turned on from the developer
   * section of the settings screen: the reciter is still being finished, and a
   * reader who never asks for it should never meet it.
   */
  haramReciter: boolean;
  hydrated: boolean;
  setHaramReciter: (on: boolean) => void;
  hydrate: (database: SQLiteDatabase) => Promise<void>;
};

let database: SQLiteDatabase | null = null;

export const useDeveloperOptionsStore = create<DeveloperOptionsState>((set, get) => ({
  haramReciter: false,
  hydrated: false,
  hydrate: async (db) => {
    database = db;
    if (get().hydrated) {
      return;
    }
    try {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        HARAM_RECITER_KEY,
      );
      set({ haramReciter: row?.value === 'on', hydrated: true });
    } catch {
      set({ haramReciter: false, hydrated: true });
    }
  },
  setHaramReciter: (on) => {
    set({ haramReciter: on, hydrated: true });
    const db = database;
    if (!db) {
      return;
    }
    void db
      .runAsync(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        HARAM_RECITER_KEY,
        on ? 'on' : 'off',
        new Date().toISOString(),
      )
      .catch(() => undefined);
  },
}));
