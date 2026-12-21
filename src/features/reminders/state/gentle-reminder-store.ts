import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

import {
  GENTLE_REMINDER_SETTING_KEY,
  gentleReminderEnabledFromSetting,
} from '../gentle-reminders';

type GentleReminderState = {
  /** Whether the five-minute gentle reminder is on. On unless turned off. */
  enabled: boolean;
  hydrated: boolean;
  setEnabled: (on: boolean) => void;
  hydrate: (database: SQLiteDatabase) => Promise<void>;
};

let database: SQLiteDatabase | null = null;

export const useGentleReminderStore = create<GentleReminderState>((set, get) => ({
  enabled: true,
  hydrated: false,
  hydrate: async (db) => {
    database = db;
    if (get().hydrated) {
      return;
    }
    try {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        GENTLE_REMINDER_SETTING_KEY,
      );
      set({ enabled: gentleReminderEnabledFromSetting(row?.value), hydrated: true });
    } catch {
      set({ enabled: true, hydrated: true });
    }
  },
  setEnabled: (on) => {
    set({ enabled: on, hydrated: true });
    const db = database;
    if (!db) {
      return;
    }
    void db
      .runAsync(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        GENTLE_REMINDER_SETTING_KEY,
        on ? 'on' : 'off',
        new Date().toISOString(),
      )
      .catch(() => undefined);
  },
}));
