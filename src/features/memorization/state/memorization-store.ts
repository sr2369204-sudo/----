import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

import {
  loadMemorizedSurahs,
  saveMemorizedSurahs,
} from '@/features/memorization/services/memorization-progress';

import { friendlyError } from '@/features/errors/friendly-error';
import {
  afterLoadFailure,
  afterLoadSuccess,
  canWriteAfterLoad,
} from '@/features/memorization/state/load-failure-guard';
type MemorizationState = {
  /** Surah numbers the reader has marked as memorized. */
  memorized: Set<number>;
  loaded: boolean;
  /** Last load failed: `memorized` is not trustworthy and writes are blocked. */
  loadFailed: boolean;
  loading: boolean;
  error: string | null;
  /** Reads the stored progress; safe to call from any screen. */
  load: (database: SQLiteDatabase) => Promise<void>;
  /** Flips one surah and persists the result. */
  toggle: (database: SQLiteDatabase, surahNumber: number) => Promise<void>;
  /** Marks several surahs memorized (`true`) or not (`false`) in one save. */
  setMemorized: (
    database: SQLiteDatabase,
    surahNumbers: number[],
    value: boolean,
  ) => Promise<void>;
  /** Clears every memorized surah. */
  reset: (database: SQLiteDatabase) => Promise<void>;
  setError: (error: string | null) => void;
};

/**
 * Shared memorization state. Lives outside the screens so the home shortcut
 * and the heart screen always show the same numbers without re-reading SQLite.
 */
export const useMemorizationStore = create<MemorizationState>((set, get) => ({
  memorized: new Set<number>(),
  loaded: false,
  loadFailed: false,
  loading: false,
  error: null,

  load: async (database) => {
    if (get().loading) {
      return;
    }
    set({ loading: true });
    try {
      const surahs = await loadMemorizedSurahs(database);
      set({ memorized: new Set(surahs), ...afterLoadSuccess(), loading: false, error: null });
    } catch (error) {
      // Keep whatever was in memory, but mark the load failed so no write
      // can persist a fallback value over the stored progress. Calling
      // `load` again is the retry; only its success re-opens writes.
      set({
        ...afterLoadFailure(),
        loading: false,
        error: friendlyError(
          error,
          'تعذر تحميل تقدم الحفظ. بياناتك المحفوظة لم تتغير؛ حاول مرة أخرى.',
        ),
      });
    }
  },

  toggle: async (database, surahNumber) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const previous = get().memorized;
    const next = new Set(previous);
    if (next.has(surahNumber)) {
      next.delete(surahNumber);
    } else {
      next.add(surahNumber);
    }
    // Optimistic so the cell lights up the instant it is tapped.
    set({ memorized: next, error: null });
    try {
      await saveMemorizedSurahs(database, [...next]);
    } catch (error) {
      set({
        memorized: previous,
        error: friendlyError(error, 'تعذر حفظ تقدم الحفظ.'),
      });
    }
  },

  setMemorized: async (database, surahNumbers, value) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const previous = get().memorized;
    const next = new Set(previous);
    let changed = false;
    for (const surahNumber of surahNumbers) {
      if (value && !next.has(surahNumber)) {
        next.add(surahNumber);
        changed = true;
      } else if (!value && next.delete(surahNumber)) {
        changed = true;
      }
    }
    if (!changed) {
      return;
    }
    // One write for the whole batch keeps multi-select fast.
    set({ memorized: next, error: null });
    try {
      await saveMemorizedSurahs(database, [...next]);
    } catch (error) {
      set({
        memorized: previous,
        error: friendlyError(error, 'تعذر حفظ تقدم الحفظ.'),
      });
    }
  },

  reset: async (database) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const previous = get().memorized;
    set({ memorized: new Set<number>(), error: null });
    try {
      await saveMemorizedSurahs(database, []);
    } catch (error) {
      set({
        memorized: previous,
        error: friendlyError(error, 'تعذر إعادة ضبط التقدم.'),
      });
    }
  },

  setError: (error) => set({ error }),
}));
