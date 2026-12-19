import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

import {
  type HeartColorKey,
  type HeartColorOverrides,
  loadHeartColorOverrides,
  saveHeartColorOverrides,
} from '@/features/memorization/services/heart-appearance';

import { friendlyError } from '@/features/errors/friendly-error';
import {
  afterLoadFailure,
  afterLoadSuccess,
  canWriteAfterLoad,
} from '@/features/memorization/state/load-failure-guard';
type HeartAppearanceState = {
  /** Colours the reader changed; empty means “follow the theme”. */
  overrides: HeartColorOverrides;
  loaded: boolean;
  /** Last load failed: `overrides` is not trustworthy and writes are blocked. */
  loadFailed: boolean;
  loading: boolean;
  error: string | null;
  /** Reads the stored colours; safe to call from any screen. */
  load: (database: SQLiteDatabase) => Promise<void>;
  /** Sets one element's colour and persists the result. */
  setColor: (database: SQLiteDatabase, key: HeartColorKey, color: string) => Promise<void>;
  /** Drops every override and falls back to the theme palette. */
  reset: (database: SQLiteDatabase) => Promise<void>;
};

/**
 * Colour choices for the heart map. Kept beside the memorization store so the
 * map and its legend always agree, and stored in the same `app_settings` table.
 */
export const useHeartAppearanceStore = create<HeartAppearanceState>((set, get) => ({
  overrides: {},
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
      const overrides = await loadHeartColorOverrides(database);
      set({ overrides, ...afterLoadSuccess(), loading: false, error: null });
    } catch (error) {
      // Calling `load` again is the retry; only its success re-opens writes,
      // so a colour tap can never persist fallback overrides over the saved ones.
      set({
        ...afterLoadFailure(),
        loading: false,
        error: friendlyError(
          error,
          'تعذر تحميل ألوان القلب. ألوانك المحفوظة لم تتغير؛ حاول مرة أخرى.',
        ),
      });
    }
  },

  setColor: async (database, key, color) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const previous = get().overrides;
    const next: HeartColorOverrides = { ...previous, [key]: color };
    // Optimistic so the map repaints as soon as a swatch is tapped.
    set({ overrides: next, error: null });
    try {
      await saveHeartColorOverrides(database, next);
    } catch (error) {
      set({
        overrides: previous,
        error: friendlyError(error, 'تعذر حفظ لون القلب.'),
      });
    }
  },

  reset: async (database) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const previous = get().overrides;
    set({ overrides: {}, error: null });
    try {
      await saveHeartColorOverrides(database, {});
    } catch (error) {
      set({
        overrides: previous,
        error: friendlyError(error, 'تعذر إعادة ضبط ألوان القلب.'),
      });
    }
  },
}));
