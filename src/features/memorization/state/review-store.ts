import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

import { friendlyError } from '@/features/errors/friendly-error';
import {
  loadReviewDates,
  reconcileReviewDates,
  saveReviewDates,
  toDateKey,
  type ReviewDates,
} from '@/features/memorization/services/review-schedule';
import {
  afterLoadFailure,
  afterLoadSuccess,
  canWriteAfterLoad,
} from '@/features/memorization/state/load-failure-guard';

type ReviewState = {
  dates: ReviewDates;
  loaded: boolean;
  /** Last load failed: `dates` is not trustworthy and writes are blocked. */
  loadFailed: boolean;
  loading: boolean;
  error: string | null;
  /**
   * Reads the saved dates and aligns them with the memorized surahs.
   * Calling it again after a failure is the retry; only a successful
   * read re-opens writes.
   */
  sync: (database: SQLiteDatabase, memorized: Iterable<number>) => Promise<void>;
  /** Records that the reader reviewed a surah today. */
  markReviewed: (database: SQLiteDatabase, surahNumber: number) => Promise<void>;
};

export const useReviewStore = create<ReviewState>((set, get) => ({
  dates: {},
  loaded: false,
  loadFailed: false,
  loading: false,
  error: null,

  sync: async (database, memorized) => {
    set({ loading: true });
    let saved: ReviewDates;
    try {
      saved = await loadReviewDates(database);
    } catch (error) {
      // Do not reconcile or save anything built on the in-memory fallback:
      // that would erase the stored review dates of every other surah.
      set({
        ...afterLoadFailure(),
        loading: false,
        error: friendlyError(
          error,
          'تعذر تحميل مواعيد المراجعة. مواعيدك المحفوظة لم تتغير؛ حاول مرة أخرى.',
        ),
      });
      return;
    }
    const next = reconcileReviewDates(memorized, saved, toDateKey(new Date()));
    set({ dates: next, ...afterLoadSuccess(), error: null });
    try {
      if (JSON.stringify(next) !== JSON.stringify(saved)) {
        await saveReviewDates(database, next);
      }
    } catch (error) {
      // The read succeeded, so `dates` still mirrors storage plus the
      // reconciliation; a later write cannot erase unseen data. Surface
      // the save failure without re-blocking writes.
      console.error('تعذر حفظ مواعيد المراجعة.', error);
      set({ error: friendlyError(error, 'تعذر حفظ مواعيد المراجعة.') });
    } finally {
      set({ loading: false });
    }
  },

  markReviewed: async (database, surahNumber) => {
    if (!canWriteAfterLoad(get())) {
      return;
    }
    const next = { ...get().dates, [surahNumber]: toDateKey(new Date()) };
    set({ dates: next });
    try {
      await saveReviewDates(database, next);
    } catch (error) {
      console.error('تعذر حفظ موعد المراجعة.', error);
      set({ error: friendlyError(error, 'تعذر حفظ موعد المراجعة.') });
    }
  },
}));
