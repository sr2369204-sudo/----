import { router } from 'expo-router';
import { create } from 'zustand';

import {
  clearSeenChapters,
  hasTourStarted,
  loadCheckpoint,
  loadSeenChapters,
  markChapterSeen,
  markTourStarted,
  saveCheckpoint,
  takeTourReset,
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
  /** The chapter he is inside right now, and the step he reached in it. */
  current: ChapterId | null;
  currentStep: number;
  /**
   * Whether the pending chapter also needs its screen opened. A hand-over to the
   * next chapter does; resuming the chapter he walked out of does not, because
   * going back there is his own move.
   */
  navigate: boolean;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  request: (chapter: ChapterId, navigate?: boolean) => void;
  /** The screen change for the pending chapter has been made. */
  clearNavigate: () => void;
  /**
   * Take the pending hand-over, but only on behalf of the chapter it belongs to.
   * Returns the chapter when it was taken, or null when there was nothing
   * waiting for this screen.
   */
  consume: (chapter: ChapterId) => ChapterId | null;
  finish: (chapter: ChapterId) => Promise<void>;
  /**
   * The tour was cut short, not finished: he opened a tile, or left the screen.
   * The chapter stays the one he is in, so coming back to that screen resumes
   * it at the step he had reached instead of starting the journey over.
   */
  interrupt: (chapter: ChapterId, step: number) => void;
  restart: () => Promise<void>;
};

export const useJourney = create<JourneyState>((set, get) => ({
  pending: null,
  pendingAt: null,
  seen: [],
  current: null,
  currentStep: 0,
  navigate: false,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) {
      return;
    }
    // A new build of the tour starts over for everyone, once.
    const fresh = await takeTourReset();
    const stored = fresh ? [] : await loadSeenChapters();
    const seen = stored.filter((id): id is ChapterId => CHAPTER_ORDER.includes(id as ChapterId));
    const checkpoint = fresh ? null : await loadCheckpoint();
    const interrupted =
      checkpoint && CHAPTER_ORDER.includes(checkpoint.chapter as ChapterId)
        ? (checkpoint.chapter as ChapterId)
        : null;
    // An unfinished chapter wins over everything: he walked away from it, he did
    // not finish it, so the journey waits on the screen he left rather than
    // arming a new one. Otherwise only a first run arms the tour by itself.
    const firstRun = fresh || !(await hasTourStarted());
    const pending = interrupted ?? (firstRun ? 'home' : null);
    set({
      seen,
      hydrated: true,
      current: interrupted,
      currentStep: interrupted && checkpoint ? checkpoint.step : 0,
      pending,
      pendingAt: pending ? Date.now() : null,
      navigate: false,
    });
  },

  request: (chapter, navigate = true) =>
    // `current` records that he is heading into this chapter, not only that a
    // screen change is pending. If the hand-over itself is lost on the way (the
    // screen mounts without it), the chapter can still be armed from here.
    set({ pending: chapter, pendingAt: Date.now(), navigate, current: chapter, currentStep: 0 }),

  clearNavigate: () => set({ navigate: false }),

  consume: (chapter) => {
    // A screen that is mounted but not on top (the reader he walked out of, still
    // in the stack) used to be able to swallow a hand-over meant for the screen
    // the journey was about to open. It consumed the pending chapter and started
    // the tour on a screen he could not see, and the screen he was looking at
    // found nothing waiting for it. Asking by name makes that impossible.
    if (get().pending !== chapter) {
      return null;
    }
    set({ pending: null, pendingAt: null, current: chapter, currentStep: 0 });
    void markTourStarted();
    void saveCheckpoint({ chapter, step: 0 });
    return chapter;
  },

  interrupt: (chapter, step) => {
    set({
      current: chapter,
      currentStep: step,
      pending: chapter,
      pendingAt: Date.now(),
      // Not a hand-over: the chapter is waiting on its own screen, not this one.
      navigate: false,
    });
    void saveCheckpoint({ chapter, step });
  },

  finish: async (chapter) => {
    const seen = get().seen;
    set({
      seen: seen.includes(chapter) ? seen : [...seen, chapter],
      current: null,
      currentStep: 0,
    });
    await saveCheckpoint(null);
    await markChapterSeen(chapter);
  },

  restart: async () => {
    await clearSeenChapters();
    await saveCheckpoint(null);
    set({
      seen: [],
      current: null,
      currentStep: 0,
      pending: 'home',
      pendingAt: Date.now(),
      navigate: true,
    });
  },
}));

/**
 * The chapter is finished: mark it, and hand the next one over.
 *
 * The screen change is left to <JourneyNavigator>, which waits until the tour
 * has actually gone idle. Pushing the route from inside the last step's
 * completion ran while the old tour was still active, so the new screen saw a
 * tour already running and never armed its own chapter, and the guard tore the
 * old one down mid-push: the journey ended on the home screen.
 */
export function continueJourney(chapter: ChapterId): void {
  const journey = useJourney.getState();
  void journey.finish(chapter);
  const next = nextChapterOf(chapter);
  if (!next) {
    return;
  }
  journey.request(next);
}

/** Open a chapter on its own screen, e.g. from the settings row. */
export function openChapter(chapter: ChapterId): void {
  // He tapped the row himself, so this screen opens the chapter's screen by hand.
  // It starts from the top: pressing "start the tour" means start, not resume the
  // step he happened to walk away from.
  useJourney.setState({ current: null, currentStep: 0 });
  useJourney.getState().request(chapter, false);
  // `navigate`, not `push`: opening a chapter must reuse the screen if it is
  // already in the stack. Pushing a second copy leaves the first one behind him,
  // still subscribed to the journey, where it can take a hand-over out of sight.
  router.navigate(CHAPTER_ROUTE[chapter] as never);
}
