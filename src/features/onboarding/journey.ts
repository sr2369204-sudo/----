import { router } from 'expo-router';
import { create } from 'zustand';

import {
  clearSeenChapters,
  hasTourStarted,
  loadSeenChapters,
  markChapterSeen,
  markTourStarted,
} from './tour-progress';

/**
 * The intro tour is split into chapters, one per screen, because a spotlight
 * can only point at something that is on screen right now. Each chapter ends by
 * handing over to the next one, so the whole app still reads as one journey.
 */
export type ChapterId =
  | 'home'
  | 'reader'
  | 'khatma'
  | 'prayer'
  | 'adhan'
  | 'azkar'
  | 'tajweed'
  | 'heart'
  | 'settings'
  | 'occasions';

export const CHAPTER_ORDER: ChapterId[] = [
  'home',
  'reader',
  'khatma',
  'prayer',
  'adhan',
  'azkar',
  'tajweed',
  'heart',
  'settings',
  'occasions',
];

export const CHAPTER_ROUTE: Record<ChapterId, string> = {
  home: '/',
  reader: '/reader',
  khatma: '/khatma',
  prayer: '/prayer-times',
  adhan: '/adhan-settings',
  azkar: '/azkar',
  tajweed: '/tajweed',
  heart: '/heart',
  settings: '/settings',
  occasions: '/occasions',
};

export const CHAPTER_TITLE: Record<ChapterId, string> = {
  home: 'البداية',
  reader: 'المصحف',
  khatma: 'الختمة',
  prayer: 'الصلاة',
  adhan: 'الأذان',
  azkar: 'الأذكار',
  tajweed: 'التجويد',
  heart: 'قلب القرآن',
  settings: 'الإعدادات',
  occasions: 'المناسبات',
};

export function chapterOfTour(tourId: string | null): ChapterId | null {
  if (!tourId || !tourId.startsWith('tour.')) {
    return null;
  }
  const chapter = tourId.slice('tour.'.length) as ChapterId;
  return CHAPTER_ORDER.includes(chapter) ? chapter : null;
}

export function nextChapterOf(chapter: ChapterId): ChapterId | null {
  const index = CHAPTER_ORDER.indexOf(chapter);
  return index >= 0 && index < CHAPTER_ORDER.length - 1 ? CHAPTER_ORDER[index + 1] : null;
}

type JourneyState = {
  /** The chapter waiting for its screen to settle before it starts. */
  pending: ChapterId | null;
  /** When that hand-over happened, so a stale one is not acted on days later. */
  pendingAt: number | null;
  /** Chapters he has already walked through. */
  seen: ChapterId[];
  hydrated: boolean;
  hydrate: () => Promise<void>;
  request: (chapter: ChapterId) => void;
  consume: () => ChapterId | null;
  finish: (chapter: ChapterId) => Promise<void>;
  restart: () => Promise<void>;
};

export const useJourney = create<JourneyState>((set, get) => ({
  pending: null,
  pendingAt: null,
  seen: [],
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) {
      return;
    }
    const stored = await loadSeenChapters();
    const seen = stored.filter((id): id is ChapterId => CHAPTER_ORDER.includes(id as ChapterId));
    // Only a first run arms the tour by itself. After that it never starts on
    // its own again, so a skipped chapter does not come back every launch.
    const firstRun = !(await hasTourStarted());
    set({
      seen,
      hydrated: true,
      pending: firstRun ? 'home' : null,
      pendingAt: firstRun ? Date.now() : null,
    });
  },

  request: (chapter) => set({ pending: chapter, pendingAt: Date.now() }),

  consume: () => {
    const pending = get().pending;
    set({ pending: null, pendingAt: null });
    void markTourStarted();
    return pending;
  },

  finish: async (chapter) => {
    const seen = get().seen;
    if (!seen.includes(chapter)) {
      set({ seen: [...seen, chapter] });
    }
    await markChapterSeen(chapter);
  },

  restart: async () => {
    await clearSeenChapters();
    set({ seen: [], pending: 'home', pendingAt: Date.now() });
  },
}));

/**
 * The end of a chapter: remember it, then hand over to the next screen so its
 * own chapter can start as soon as the screen is laid out.
 */
export function continueJourney(chapter: ChapterId): void {
  const journey = useJourney.getState();
  void journey.finish(chapter);
  const next = nextChapterOf(chapter);
  if (!next) {
    return;
  }
  journey.request(next);
  router.push(CHAPTER_ROUTE[next] as never);
}

/** Open a chapter on its own screen, e.g. from the settings row. */
export function openChapter(chapter: ChapterId): void {
  useJourney.getState().request(chapter);
  if (CHAPTER_ROUTE[chapter] === '/') {
    router.push('/');
    return;
  }
  router.push(CHAPTER_ROUTE[chapter] as never);
}
