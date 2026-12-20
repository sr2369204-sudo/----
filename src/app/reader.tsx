/* eslint-disable react-hooks/immutability -- expo-audio exposes `loop` and
   `playbackRate` on AudioPlayer/AudioPlaylist only as mutable properties. */
import { Link, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { toDateKey } from '@/features/memorization/services/review-schedule';
import { KhatmaPickSheet } from '@/features/khatma/components/khatma-pick-sheet';
import {
  requestPageWordPress,
  requestShubaPlay,
  requestShubaWordPress,
  useChapterAutoStart,
  useTourAnchor,
  useTourStepId,
} from '@/features/onboarding';
import {
  KhatmaReachedToast,
  type KhatmaReachedEvent,
} from '@/features/khatma/components/khatma-reached-toast';
import {
  khatmaCoversPage,
  khatmaHasanat,
  khatmaRangeHasPage,
  undoKhatmaMarkSaved,
  khatmaStatus,
  activeEntry,
  loadKhatmaList,
  markKhatmaReached,
} from '@/features/khatma/services/khatma';
import { recordPageRead } from '@/features/reader/services/reading-history';
import {
  useAudioPlayer,
  useAudioPlaylist,
  useAudioPlaylistStatus,
  useAudioPlayerStatus,
  setAudioModeAsync,
} from 'expo-audio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  FlatList,
  useWindowDimensions,
} from 'react-native';
import { BUNDLED_SURAH_DIRECTORY } from '@/features/quran/data/bundled-surah-directory';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';

import { Spacing } from '@/constants/theme';
import { useKeepScreenAwake } from '@/hooks/use-keep-screen-awake';
import { SqliteAnnotationRepository } from '@/features/annotations/repositories/sqlite-annotation-repository';
import type { Highlight, SavedWord } from '@/features/annotations/types';
import {
  ContentUnavailableError,
  HARAM_RECITER_ID,
  hasAyahTimings,
  hasWordTimings,
  isFullSurahReciter,
  isHaramReciter,
  quranContentProvider,
  reciterForRewayah,
  usesAlignerWordTimings,
  type AyahWordTiming,
  type RecitationTrack,
  type Rewayah,
} from '@/features/quran/services/content-provider';
import {
  downloadRecitationTrack,
  loadFullSurahAyahTimings,
  resolveOfflineTracks,
} from '@/features/reader/services/recitation-offline';
import {
  HARAM_COVERED_SURAHS,
  HARAM_UNCOVERED_SURAHS,
} from '@/features/quran/services/haram-word-timings';
import {
  downloadPercent,
  isStoredTrackUri,
} from '@/features/reader/services/recitation-download-progress';
import { getOfflineWordUri } from '@/features/reader/services/word-audio-offline';
import { LocalQuranCache } from '@/features/quran/services/local-quran-cache';
import type { MushafPage, QuranSurahDirectory } from '@/features/quran/types';
import type { ElementRect, TopicBand } from '@/features/reader/components/MushafPageViewer';
import {
  RecitationPlayMenu,
  RecitationPlayer,
  RecitationScopeDialog,
  ReciterPickerDialog,
  nextPlaybackRate,
  sortRecitersForDisplay,
  type PlayScopeChoice,
  type RepeatMode,
} from '@/features/reader/components/RecitationPlayer';
import { SwipePageViewer } from '@/features/reader/components/SwipePageViewer';
import { RotationVeil } from '@/features/reader/components/RotationVeil';
import {
  beginTurn,
  noteRefitEnd,
  noteRefitStart,
  type RefitOrigin,
} from '@/features/reader/components/rotationTurn';
import { ShubaDiffIcon } from '@/features/reader/components/shuba-diff-icon';
import { useCardWordAudio } from '@/features/reader/hooks/use-card-word-audio';
import { SelectionToolbar } from '@/features/reader/components/SelectionToolbar';
import {
  loadSelection,
  saveSelection,
  selectionCoversAyah,
} from '@/features/reader/services/selection-persistence';
import {
  extendSelectionRange,
  rangeAyahNumbers,
  withPageAyahs,
} from '@/features/reader/services/selection-range';
import { Tasmi3Panel } from '@/features/reader/components/Tasmi3Panel';
import type { QuranLabWordReview } from '@/features/quranlab/feedback/recitation-review';
import { MushafPageCache } from '@/features/reader/services/mushaf-page-cache';
import { perfStart } from '@/features/reader/services/reader-perf';
import {
  buildRecitationQueue,
  getAvailableAyahRepeatCounts,
  resolveAyahRepeatCount,
  type RecitationQueue,
  type RecitationScope,
} from '@/features/reader/services/recitation-queue';
import { TajweedGuideDialog } from '@/features/reader/components/TajweedGuideDialog';
import {
  saveLastReadingPosition,
  type AyahReference,
} from '@/features/reader/services/reading-progress';
import {
  DEFAULT_READER_TOOLBAR_SHAPE,
  DEFAULT_RECITER_ID,
  isReaderToolbarShape,
  useReaderPreferencesStore,
} from '@/features/reader/state/reader-preferences-store';
import { useDeveloperOptionsStore } from '@/features/settings/state/developer-options-store';
import {
  useReaderSelectionStore,
  type ReaderSelection,
} from '@/features/reader/state/selection-store';
import {
  getSectionContainingAyah,
  getTopicSections,
} from '@/features/surah-topics/services/surah-topics';
import { SurahTopicsSheet } from '@/features/surah-topics/components/SurahTopicsSheet';
import type { TopicSection } from '@/features/surah-topics/types';
import { useIsNightTheme, useTheme, useThemeName } from '@/hooks/use-theme';

import { friendlyError, NETWORK_ERROR_MESSAGE } from '@/features/errors/friendly-error';
type NavigationMode = 'page' | 'surah' | 'juz';
type BookmarkedAyah = { surahNumber: number; ayahNumber: number };
const PAGE_QUERY_RETRY_COUNT = 2;
/** The page text is fitted to its column, so the reader always uses one natural size. */
const MUSHAF_FONT_SIZE = 44;
/** Gap between the floating recitation player and the bottom safe area. */
const RECITATION_PLAYER_BOTTOM_GAP = 10;
/**
 * Fills for the thematic-section bands, cycled in order so two neighbouring
 * sections on the same page never share a colour. Translucent, so the words
 * under a band stay as legible as they are without it.
 */
const TOPIC_BAND_COLORS = [
  'rgba(214, 158, 46, 0.34)',
  'rgba(76, 155, 104, 0.32)',
  'rgba(74, 132, 196, 0.30)',
  'rgba(186, 104, 148, 0.30)',
  'rgba(138, 112, 196, 0.30)',
  'rgba(206, 122, 72, 0.32)',
  'rgba(60, 168, 166, 0.30)',
  'rgba(160, 140, 70, 0.32)',
];
/** Stable empty list so the viewer never re-renders on a fresh array. */
const EMPTY_TOPIC_BANDS: TopicBand[] = [];

/**
 * The palette slot of a section: its ordinal among its surah's sections. Tying
 * the colour to the section itself — rather than to its order on the page —
 * keeps a section that runs over a page break the same colour on every page.
 */
function topicSectionColorIndex(section: TopicSection): number {
  const ordinal = getTopicSections(section.surahNumber).findIndex(
    (candidate) => candidate.id === section.id,
  );
  return (ordinal < 0 ? 0 : ordinal) % TOPIC_BAND_COLORS.length;
}

export default function ReaderScreen() {
  // Reading must not be interrupted by the screen turning itself off.
  useKeepScreenAwake();
  const params = useLocalSearchParams<{
    surahNumber?: string | string[];
    pageNumber?: string | string[];
    ayahNumber?: string | string[];
  }>();
  const rawSurahNumber = firstParam(params.surahNumber);
  const rawPageNumber = firstParam(params.pageNumber);
  const rawAyahNumber = firstParam(params.ayahNumber);
  const colors = useTheme();
  // The Mushaf page goes fully dark (black page, light text) only in the night
  // appearance; the regular dark appearance keeps it on the light parchment.
  const isNightTheme = useIsNightTheme();
  const insets = useSafeAreaInsets();
  const database = useSQLiteContext();
  const queryClient = useQueryClient();
  // Timing log: the clock for "reader open to first page painted" starts here.
  useState(() => {
    perfStart('reader-open');
    return null;
  });
  // Resolves surah, juz, and ayah references from the on-device index so the
  // reader can navigate without a connection once the pages are saved.
  const quranCache = useMemo(() => new LocalQuranCache(database), [database]);
  const player = useAudioPlayer(null, { updateInterval: 100 });
  const playerStatus = useAudioPlayerStatus(player);
  // A tighter interval than the 500ms default: the word being recited has to be
  // followed word by word, and a word only lasts a few hundred milliseconds.
  const recitationPlaylist = useAudioPlaylist({ loop: 'none', updateInterval: 150 });
  const recitationStatus = useAudioPlaylistStatus(recitationPlaylist);
  const storedReciterId = useReaderPreferencesStore((state) => state.reciterId);
  const rewayah = useReaderPreferencesStore((state) => state.rewayah);
  // The two riwayat never share a reciter id, so the one that plays is the one
  // the chosen riwaya owns; the stored id is kept for the other riwaya.
  const reciterId = reciterForRewayah(rewayah, storedReciterId);
  const selection = useReaderSelectionStore((state) => state.selection);
  const selectWord = useReaderSelectionStore((state) => state.selectWord);
  const selectAyah = useReaderSelectionStore((state) => state.selectAyah);
  const selectAyahRange = useReaderSelectionStore((state) => state.selectAyahRange);
  // The selection outlives the page it was made on: it is put back from
  // storage when the reader opens and written back whenever it changes.
  const [selectionRestored, setSelectionRestored] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadSelection(database)
      .then((stored) => {
        // Only fill in an empty selection: a pick made while the database was
        // still opening must win over what was stored before.
        if (
          !cancelled &&
          stored &&
          useReaderSelectionStore.getState().selection === null
        ) {
          useReaderSelectionStore.getState().restoreSelection(stored);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setSelectionRestored(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [database]);
  useEffect(() => {
    if (!selectionRestored) {
      return;
    }
    void saveSelection(database, selection).catch(() => undefined);
  }, [database, selection, selectionRestored]);

  useEffect(() => {
    if (!selection) {
      setSelectionAnchorPage(null);
    }
  }, [selection]);
  const [pageNumber, setPageNumber] = useState<number | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkedAyah[]>([]);
  const [bookmarkRevision, setBookmarkRevision] = useState(0);
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const [savedWordRevision, setSavedWordRevision] = useState(0);
  const [recitationQueue, setRecitationQueue] = useState<RecitationQueue | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const seekArmedRef = useRef(false);
  const [scopeDialogOpen, setScopeDialogOpen] = useState(false);
  const [scopeIntent, setScopeIntent] = useState<'play' | 'tasmi3'>('play');
  const [recitationBusy, setRecitationBusy] = useState(false);
  // How far the recording the player is about to start has been fetched: null
  // until a fetch begins, then the percentage the ring around the reciter photo
  // fills to. `preparing` covers the moment before the first byte arrives.
  const [recitationLoad, setRecitationLoad] = useState<{
    preparing: boolean;
    percent: number | null;
  } | null>(null);
  const [recitationError, setRecitationError] = useState<string | null>(null);
  const [tasmi3Session, setTasmi3Session] = useState<RecitationScope | null>(null);
  const [tasmi3Revealed, setTasmi3Revealed] = useState(false);
  /** Whether a take has begun, so the page is only hidden once he starts. */
  const [tasmi3Started, setTasmi3Started] = useState(false);
  const [tasmi3Feedback, setTasmi3Feedback] = useState<Record<number, QuranLabWordReview[]>>({});
  // The word the reader has reached in the memorisation ayah, as the model
  // heard it. It is a place in the text only, never a judgement.
  const [tasmi3Word, setTasmi3Word] = useState<number | null>(null);
  const [selectionAnchor, setSelectionAnchor] = useState<ElementRect | null>(null);
  // The page the bar belongs to: a run keeps its highlight on every page it
  // covers, but the bar itself only sits over the ayah he actually touched.
  const [selectionAnchorPage, setSelectionAnchorPage] = useState<number | null>(null);
  const [highlightRevision, setHighlightRevision] = useState(0);
  const [displaySaveError, setDisplaySaveError] = useState<string | null>(null);
  const [highlightError, setHighlightError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  // A word's own recording, from the one place the reader already trusts: the
  // copy it keeps offline, else the same word-by-word file a tap on the word
  // plays. Both readings of the difference card and the page's own tap go
  // through here, so they cannot drift to different files or numberings.
  const wordAudioUrl = useCallback(
    (surahNumber: number, ayahNumber: number, position: number): string =>
      getOfflineWordUri(surahNumber, ayahNumber, position) ??
      quranContentProvider.getWordAudioUrlForPosition(surahNumber, ayahNumber, position),
    [],
  );
  // The listen buttons in the difference card play one word each: حفص out of the
  // word's own clip, شعبة out of its surah's recording. Both use the same player
  // as a word's pronunciation, so a word never sounds over the recitation or
  // over another clip.
  const pauseRecitationForWord = useCallback(() => {
    recitationPlaylist.pause();
  }, [recitationPlaylist]);
  const cardHafsWordUrl = useCallback(
    (target: { surahNumber: number; ayahNumber: number; position: number }): string =>
      wordAudioUrl(target.surahNumber, target.ayahNumber, target.position),
    [wordAudioUrl],
  );
  const cardWordAudio = useCardWordAudio(player, playerStatus, {
    hafsWordUrl: cardHafsWordUrl,
    onBeforePlay: pauseRecitationForWord,
    onError: setAudioError,
  });
  const stopCardWordAudio = cardWordAudio.stop;
  const forgetCardWordSource = cardWordAudio.forgetSource;
  // A recitation that starts from the player's own play button ends the word
  // sound too: two recitations at once is exactly what this button must not
  // cause.
  useEffect(() => {
    if (recitationStatus.playing) {
      stopCardWordAudio();
    }
  }, [recitationStatus.playing, stopCardWordAudio]);
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [tajweedGuideOpen, setTajweedGuideOpen] = useState(false);
  const [tajweedExampleSeed, setTajweedExampleSeed] = useState(0);
  const [topicsOpen, setTopicsOpen] = useState(false);
  // True while the thematic-section overlay is on: every section on the current
  // page is tinted in its own colour so the reader sees the grouping at a
  // glance. Kept apart from the sheet, so the bands stay on after the list is
  // closed and the reader can study the page without any chrome.
  const [topicOverlayOn, setTopicOverlayOn] = useState(false);
  // The thematic section the reader chose: jumped to and highlighted once its
  // page is the one actually on screen. A ref, not state, so applying the jump
  // never adds a second render pass.
  const pendingTopicSection = useRef<{ section: TopicSection; pageNumber: number } | null>(null);
  const [navigationMode, setNavigationMode] = useState<NavigationMode>('surah');
  const [navigationValue, setNavigationValue] = useState('');
  const [navigationBusy, setNavigationBusy] = useState(false);
  const audioRequest = useRef(0);
  const [navVisible, setNavVisible] = useState(false);
  const [reciterPickerOpen, setReciterPickerOpen] = useState(false);
  const [navbarHeight, setNavbarHeight] = useState(0);
  const [navAnimation] = useState(() => new Animated.Value(0));
  // JS-driven twin of navAnimation: size/radius can't run on the native driver.
  const [navGrow] = useState(() => new Animated.Value(0));
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // Sideways, the page is a column in the middle of the screen and the empty
  // margins either side of it are the same background the page sits on.
  const isLandscape = windowWidth > windowHeight;
  // Turning the phone re-lays the page out. The veil over that work, and the
  // bookkeeping that keeps it up until the page is really drawn, live outside
  // this screen's state (see rotationTurn): a veil that waited for this render
  // arrived after the page had already been laid out in the old shape, and one
  // held in state is torn down and rebuilt with the screen under it.
  const startedLandscape = useRef(isLandscape);
  useEffect(() => {
    let landscape = startedLandscape.current;
    const sub = Dimensions.addEventListener(
      'change',
      ({ window: next }: { window: { width: number; height: number } }) => {
        const turned = next.width > next.height;
        if (turned === landscape) {
          return;
        }
        landscape = turned;
        // The first thing a turn produces: the veil goes up here, before this
        // screen has re-rendered for the new shape, and the page is told the mode.
        beginTurn(turned);
      },
    );
    return () => sub.remove();
  }, []);
  const handleCurrentPageRefit = useCallback(
    (refitting: boolean, origin: RefitOrigin, didLayout: boolean) => {
      if (refitting) {
        noteRefitStart();
        return;
      }
      noteRefitEnd(origin, didLayout);
    },
    [],
  );
  const [navFullHeight, setNavFullHeight] = useState(96);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('none');
  const [ayahRepeatCount, setAyahRepeatCount] = useState(1);
  const [playbackRate, setPlaybackRate] = useState(1);
  // Stops the recitation after this many minutes (null = off), for listening before sleep.
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  // True while the reader has tucked the floating player away by tapping the
  // page, so the verse it covers can be read while the recitation keeps going.
  const [playerHidden, setPlayerHidden] = useState(false);
  // True while the long-press play menu is open.
  const [playMenuOpen, setPlayMenuOpen] = useState(false);
  const [recitationFabPan] = useState(() => new Animated.ValueXY());
  const recitationFabOffset = useRef({ x: 0, y: 0 });
  const recitationFabResponder = useMemo(
    () =>
      // PanResponder reads these values only from gesture callbacks.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5,
        onPanResponderGrant: () => {
          recitationFabPan.setOffset(recitationFabOffset.current);
          recitationFabPan.setValue({ x: 0, y: 0 });
        },
        onPanResponderMove: Animated.event(
          [null, { dx: recitationFabPan.x, dy: recitationFabPan.y }],
          { useNativeDriver: false },
        ),
        onPanResponderRelease: (_, gesture) => {
          recitationFabOffset.current = {
            x: recitationFabOffset.current.x + gesture.dx,
            y: recitationFabOffset.current.y + gesture.dy,
          };
          recitationFabPan.flattenOffset();
        },
      }),
    [recitationFabPan],
  );
  // Mirrors `navVisible` so the page's background-tap callback can read the
  // current state without depending on render state.
  const navVisibleRef = useRef(false);

  // The navbar and the floating recitation button are one piece of chrome: a
  // single tap anywhere on the page brings both up, so the reader never has to
  // aim at a specific control to reach the recitation settings.
  const showNavbar = useCallback(() => {
    navVisibleRef.current = true;
    setNavVisible(true);
    Animated.timing(navAnimation, {
      toValue: 1,
      duration: NAV_OPEN_MS,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    Animated.timing(navGrow, {
      toValue: 1,
      duration: NAV_OPEN_MS,
      easing: NAV_EASING[NAV_VARIANT],
      useNativeDriver: false,
    }).start();
  }, [navAnimation, navGrow]);

  const hideNavbar = useCallback(() => {
    navVisibleRef.current = false;
    setNavVisible(false);
    Animated.timing(navAnimation, {
      toValue: 0,
      duration: 300,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    Animated.timing(navGrow, { toValue: 0, duration: 300, useNativeDriver: false }).start();
  }, [navAnimation, navGrow]);

  // A tap toggles the chrome: the first one brings the navbar and the recitation
  // button up, the next puts them — and any word/ayah tools — away again.
  const toggleChrome = useCallback(() => {
    if (navVisibleRef.current) {
      useReaderSelectionStore.getState().clearSelection();
      hideNavbar();
      return;
    }
    showNavbar();
  }, [hideNavbar, showNavbar]);

  // While a recitation is loaded, one tap tucks the floating player and the
  // navbar away together and the next tap brings both back, for a single ayah
  // as much as for a run of ayahs.
  // The hidden flag is mirrored in a ref and the toggle ignores a second call
  // within 300 ms: two reports of one tap (page message plus ayah/word press)
  // used to hide and re-show the bar in the same instant, so it looked stuck.
  const playerHiddenRef = useRef(false);
  const lastChromeToggleRef = useRef(0);
  const togglePlayerChrome = useCallback(() => {
    const now = Date.now();
    if (now - lastChromeToggleRef.current < 300) {
      return;
    }
    lastChromeToggleRef.current = now;
    if (playerHiddenRef.current) {
      playerHiddenRef.current = false;
      setPlayerHidden(false);
      showNavbar();
      return;
    }
    playerHiddenRef.current = true;
    setPlayerHidden(true);
    hideNavbar();
  }, [hideNavbar, showNavbar, setPlayerHidden]);

  const startLocationQuery = useQuery({
    queryKey: [
      'quran',
      'reader-start',
      rawSurahNumber ?? '',
      rawAyahNumber ?? '',
      rawPageNumber ?? '',
    ],
    queryFn: async () => {
      if (rawPageNumber !== undefined) {
        const requestedPage = parseArabicNumber(rawPageNumber);
        if (!Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > 604) {
          throw new ContentUnavailableError('invalid-data', 'Invalid Mushaf page route parameter.');
        }
        return requestedPage;
      }
      if (rawAyahNumber !== undefined) {
        const requestedSurah = parseArabicNumber(rawSurahNumber ?? '');
        const requestedAyah = parseArabicNumber(rawAyahNumber);
        if (
          !Number.isInteger(requestedSurah) ||
          requestedSurah < 1 ||
          requestedSurah > 114 ||
          !Number.isInteger(requestedAyah) ||
          requestedAyah < 1 ||
          requestedAyah > 286
        ) {
          throw new ContentUnavailableError('invalid-data', 'Invalid ayah route parameter.');
        }
        return quranCache.getPageNumberForAyah(requestedSurah, requestedAyah);
      }
      // An explicit surah always wins, Al-Fatiha included. Resuming the saved
      // position is the request that carries no route parameter at all, so the
      // two cases can no longer collapse into the same value.
      if (rawSurahNumber !== undefined) {
        const requestedSurah = parseArabicNumber(rawSurahNumber);
        if (!Number.isInteger(requestedSurah) || requestedSurah < 1 || requestedSurah > 114) {
          throw new ContentUnavailableError('invalid-data', 'Invalid surah route parameter.');
        }
        return quranCache.getPageNumberForSurah(requestedSurah);
      }

      const saved = await database.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_settings WHERE key = 'reader.lastPage'",
      );
      if (!saved) {
        return 1;
      }
      const savedPage = Number(saved.value);
      // A damaged saved position must never block reading: start at page 1.
      if (!Number.isInteger(savedPage) || savedPage < 1 || savedPage > 604) {
        return 1;
      }
      return savedPage;
    },
    staleTime: Infinity,
  });

  const activePageNumber = pageNumber ?? startLocationQuery.data ?? null;

  const displayPreferencesQuery = useQuery({
    queryKey: ['reader', 'display-preferences'],
    queryFn: async () => {
      const rows = await database.getAllAsync<{ key: string; value: string }>(
        `SELECT key, value FROM app_settings
         WHERE key IN ('reader.showTajweed', 'reader.shubaDiff', 'reader.toolbarSize', 'reader.toolbarShape', 'reader.markerScale')`,
      );
      const preferences = new Map(rows.map((row) => [row.key, row.value]));
      const savedTajweed = preferences.get('reader.showTajweed');
      const rawToolbarSize = Number(preferences.get('reader.toolbarSize') ?? 44);
      const savedToolbarShape = preferences.get('reader.toolbarShape') ?? DEFAULT_READER_TOOLBAR_SHAPE;
      const rawMarkerScale = Number(preferences.get('reader.markerScale') ?? 1.1);
      // Any saved value that is damaged or out of range quietly falls back to
      // its default instead of putting an error on the reader.
      const savedToolbarSize =
        Number.isInteger(rawToolbarSize) && rawToolbarSize >= 32 && rawToolbarSize <= 56 ? rawToolbarSize : 44;
      const savedMarkerScale =
        Number.isFinite(rawMarkerScale) && rawMarkerScale >= 0.8 && rawMarkerScale <= 1.8 ? rawMarkerScale : 1.1;
      const toolbarShape = isReaderToolbarShape(savedToolbarShape)
        ? savedToolbarShape
        : DEFAULT_READER_TOOLBAR_SHAPE;
      return {
        showTajweed: savedTajweed === 'false' ? false : true,
        // Off unless he turned it on: the marks are a comparison aid, not the
        // way the page is meant to read.
        showShubaDiff: preferences.get('reader.shubaDiff') === 'true',
        toolbarSize: savedToolbarSize,
        toolbarShape,
        markerScale: savedMarkerScale,
      };
    },
    staleTime: Infinity,
  });

  // Display settings are edited on the settings screen, which writes straight
  // to the database. The reader therefore re-reads them every time it comes back
  // on screen instead of keeping whatever was cached when it first opened.
  useFocusEffect(
    useCallback(() => {
      void queryClient.refetchQueries({ queryKey: ['reader', 'display-preferences'] });
    }, [queryClient]),
  );

  const showTajweed = displayPreferencesQuery.data?.showTajweed ?? true;
  const showShubaDiff = displayPreferencesQuery.data?.showShubaDiff ?? false;
  const toggleShubaDiff = useCallback(() => {
    const preferences = displayPreferencesQuery.data;
    if (!preferences) {
      return;
    }
    queryClient.setQueryData(['reader', 'display-preferences'], {
      ...preferences,
      showShubaDiff: !preferences.showShubaDiff,
    });
  }, [displayPreferencesQuery.data, queryClient]);
  const toggleTajweed = useCallback(() => {
    const preferences = displayPreferencesQuery.data;
    if (!preferences) {
      return;
    }
    queryClient.setQueryData(['reader', 'display-preferences'], {
      ...preferences,
      showTajweed: !preferences.showTajweed,
    });
  }, [displayPreferencesQuery.data, queryClient]);
  const displayPreferencesError =
    displaySaveError ??
    (displayPreferencesQuery.error instanceof Error
      ? friendlyError(displayPreferencesQuery.error, 'تعذر تحميل إعدادات القراءة.')
      : displayPreferencesQuery.error
        ? 'تعذر تحميل إعدادات القراءة المحفوظة.'
        : null);

  useEffect(() => {
    if (!displayPreferencesQuery.data) {
      return;
    }
    let active = true;
    Promise.all([
      saveSetting(database, 'reader.showTajweed', String(showTajweed)),
      saveSetting(database, 'reader.shubaDiff', String(showShubaDiff)),
    ])
      .then(() => {
        if (active) {
          setDisplaySaveError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setDisplaySaveError(
            friendlyError(error, 'تعذر حفظ إعداد القراءة.'),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [database, displayPreferencesQuery.data, showShubaDiff, showTajweed]);

  const pageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, activePageNumber],
    enabled: activePageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    placeholderData: (previousData) => previousData,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => {
      if (activePageNumber === null) {
        throw new Error('لم يُحدد رقم صفحة المصحف.');
      }
      return new MushafPageCache(database).getPage(activePageNumber);
    },
  });

  // The page the strip can actually show. While a newly requested page is still
  // loading `pageQuery` keeps the previous one, so this is the only number that
  // describes what is on screen.
  const renderedPageNumber = pageQuery.data?.page.pageNumber ?? null;
  // Neighbours are resolved around the page on screen, never around the page
  // still loading. A turn is only accepted once its target is already mounted
  // and painted, so the strip always has a prepared page in each direction and
  // never has to fall back to a half-rendered one.
  const neighbourBaseNumber = renderedPageNumber ?? activePageNumber;
  const prevPageNumber =
    neighbourBaseNumber && neighbourBaseNumber > 1 ? neighbourBaseNumber - 1 : null;
  const prevPageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, prevPageNumber],
    enabled: prevPageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(prevPageNumber!),
  });

  const nextPageNumber =
    neighbourBaseNumber && neighbourBaseNumber < 604 ? neighbourBaseNumber + 1 : null;
  const nextPageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, nextPageNumber],
    enabled: nextPageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(nextPageNumber!),
  });

  // One more page on each side. The strip mounts them quietly once the nearer
  // pages are painted, so a second quick turn lands on a page that is ready.
  const prev2PageNumber =
    neighbourBaseNumber && neighbourBaseNumber > 2 ? neighbourBaseNumber - 2 : null;
  const prev2PageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, prev2PageNumber],
    enabled: prev2PageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(prev2PageNumber!),
  });
  const next2PageNumber =
    neighbourBaseNumber && neighbourBaseNumber <= 602 ? neighbourBaseNumber + 2 : null;
  const next2PageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, next2PageNumber],
    enabled: next2PageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(next2PageNumber!),
  });

  // Three pages each way feed the pager's directional mount: while the
  // reader flips quickly, the page three ahead in the turn direction is
  // already building, so consecutive turns land on painted pages instead of
  // a loading spinner. Data only here; the pager decides what mounts.
  const prev3PageNumber =
    neighbourBaseNumber && neighbourBaseNumber > 3 ? neighbourBaseNumber - 3 : null;
  const prev3PageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, prev3PageNumber],
    enabled: prev3PageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(prev3PageNumber!),
  });
  const next3PageNumber =
    neighbourBaseNumber && neighbourBaseNumber <= 601 ? neighbourBaseNumber + 3 : null;
  const next3PageQuery = useQuery({
    queryKey: ['quran', 'mushaf-page', 19, next3PageNumber],
    enabled: next3PageNumber !== null,
    staleTime: 24 * 60 * 60 * 1000,
    retry: retryPageQuery,
    retryDelay: pageQueryRetryDelay,
    queryFn: () => new MushafPageCache(database).getPage(next3PageNumber!),
  });

  // Further pages are only read into memory (data and font, no view), so they
  // are ready the moment the window reaches them. The wait is long enough
  // that the reads (database row, hash checks, font file) land after the turn
  // animation and the outer page mount, never inside the next gesture.
  useEffect(() => {
    if (!neighbourBaseNumber) {
      return undefined;
    }
    const handle = setTimeout(() => {
      for (const offset of [4, -4, 5, -5]) {
        const target = neighbourBaseNumber + offset;
        if (target < 1 || target > 604) {
          continue;
        }
        void queryClient.prefetchQuery({
          queryKey: ['quran', 'mushaf-page', 19, target],
          staleTime: 24 * 60 * 60 * 1000,
          queryFn: () => new MushafPageCache(database).getPage(target),
        });
      }
    }, 600);
    return () => clearTimeout(handle);
  }, [database, neighbourBaseNumber, queryClient]);

  const directoryQuery = useQuery({
    queryKey: ['quran', 'surah-directory'],
    queryFn: () => quranCache.loadSurahDirectory(),
    staleTime: 24 * 60 * 60 * 1000,
  });

  const khatmaQuery = useQuery({
    queryKey: ['khatmas'],
    queryFn: () => loadKhatmaList(database),
    staleTime: 0,
  });
  const [khatmaEvent, setKhatmaEvent] = useState<KhatmaReachedEvent | null>(null);
  const [khatmaPick, setKhatmaPick] = useState<{
    page: number;
    ids: string[];
    stoppedAt: { surahNumber: number; ayahNumber: number } | null;
  } | null>(null);
  const [khatmaUndo, setKhatmaUndo] = useState<{ id: number; khatmaId: string; page: number } | null>(null);

  const haramReciterEnabled = useDeveloperOptionsStore((state) => state.haramReciter);
  const recitersQuery = useQuery({
    queryKey: ['quran', 'reciters', rewayah, haramReciterEnabled],
    queryFn: () =>
      quranContentProvider.getReciters(rewayah, { includeExperimental: haramReciterEnabled }),
    staleTime: 24 * 60 * 60 * 1000,
  });

  // The reciters readers look for first lead every list; the rest keep source order.
  const reciters = useMemo(
    () => sortRecitersForDisplay(recitersQuery.data ?? []),
    [recitersQuery.data],
  );

  const page = pageQuery.data?.page;
  // The ayah range a memorisation take covers, resolved to the words of each
  // ayah in order. A take may cover one ayah or a run of them read in turn; the
  // words come from the page on screen, so when any ayah of the range is not on
  // it the whole list is null and the comparison never starts.
  const quranLabAyahs = useMemo(() => {
    const range =
      tasmi3Session?.type === 'ayah'
        ? {
            surahNumber: tasmi3Session.surahNumber,
            fromAyah: tasmi3Session.ayahNumber,
            toAyah: tasmi3Session.ayahNumber,
          }
        : tasmi3Session?.type === 'ayahRange'
          ? {
              surahNumber: tasmi3Session.surahNumber,
              fromAyah: tasmi3Session.fromAyah,
              toAyah: tasmi3Session.toAyah,
            }
          : null;
    if (!range || !page) {
      return null;
    }
    const ayahs: { ayahNumber: number; words: string[] }[] = [];
    for (let ayahNumber = range.fromAyah; ayahNumber <= range.toAyah; ayahNumber += 1) {
      const ayah = page.ayahs.find(
        (candidate) =>
          candidate.surahNumber === range.surahNumber && candidate.ayahNumber === ayahNumber,
      );
      if (!ayah) {
        return null;
      }
      ayahs.push({ ayahNumber, words: ayah.words.map((word) => word.textUthmani) });
    }
    return { surahNumber: range.surahNumber, ayahs };
  }, [page, tasmi3Session]);
  const quranLabAyahWords = quranLabAyahs
    ? quranLabAyahs.ayahs.flatMap((ayah) => ayah.words)
    : null;
  const quranLabAyahWordCounts = quranLabAyahs
    ? quranLabAyahs.ayahs.map((ayah) => ayah.words.length)
    : null;

  // While memorisation listening runs, the words of the scope appear one by one
  // up to the place the reader has reached. Completed-word reviews are layered
  // onto their Mushaf words and remain visible after listening.
  const tasmi3Reveal = useMemo(() => {
    if (!quranLabAyahs) {
      return null;
    }
    const reveals: {
      ayahId: string;
      upTo: number;
      wordReviews: QuranLabWordReview[];
    }[] = [];
    let remaining = tasmi3Revealed ? Number.MAX_SAFE_INTEGER : (tasmi3Word ?? 0);
    for (const ayah of quranLabAyahs.ayahs) {
      const upTo = tasmi3Revealed
        ? ayah.words.length
        : Math.max(0, Math.min(ayah.words.length, remaining));
      const wordReviews = tasmi3Feedback[ayah.ayahNumber] ?? [];
      if (upTo > 0 || wordReviews.length > 0) {
        reveals.push({
          ayahId: `ayah-${quranLabAyahs.surahNumber}-${ayah.ayahNumber}`,
          upTo,
          wordReviews,
        });
      }
      remaining -= ayah.words.length;
      if (!tasmi3Revealed && remaining <= 0) {
        break;
      }
    }
    return reveals.length > 0 ? reveals : null;
  }, [quranLabAyahs, tasmi3Feedback, tasmi3Revealed, tasmi3Word]);

  // The same verdicts as one flat line for the card: every word of the scope, in
  // the order he reads them, passed or to look at or not reached yet.
  const tasmi3WordStatus = useMemo(() => {
    if (!quranLabAyahs) {
      return null;
    }
    const states: ('ok' | 'wrong' | 'pending')[] = [];
    const reached = tasmi3Revealed ? Number.MAX_SAFE_INTEGER : (tasmi3Word ?? 0);
    let start = 0;
    for (const ayah of quranLabAyahs.ayahs) {
      const reviews = tasmi3Feedback[ayah.ayahNumber] ?? [];
      for (let index = 0; index < ayah.words.length; index += 1) {
        const review = reviews.find((entry) => entry.index === index);
        if (review?.state === 'plain') {
          states.push('pending');
        } else if (review?.flagged) {
          states.push('wrong');
        } else if (start + index < reached) {
          states.push('ok');
        } else {
          states.push('pending');
        }
      }
      start += ayah.words.length;
    }
    return states;
  }, [quranLabAyahs, tasmi3Feedback, tasmi3Word, tasmi3Revealed]);

  // The ayah the reciter is on right now. It drives the frame drawn around the
  // ayah on the page as well as the automatic page turn that keeps the reader
  // in step with the recitation.
  const queueTrack = recitationQueue?.tracks[
    Math.floor(recitationStatus.currentIndex / ayahRepeatCount)
  ] ?? null;

  // A whole-surah reciter plays one file for the surah. When the source has the
  // start of every ayah inside that file, the player position tells which ayah
  // is being recited, and the highlight and page turn follow it ayah by ayah.
  const fullSurahTimingsQuery = useQuery({
    queryKey: ['quran', 'full-surah-ayah-timings', reciterId, queueTrack?.surahNumber ?? 0],
    enabled: queueTrack !== null && queueTrack.ayahNumber === 0 && isFullSurahReciter(reciterId),
    staleTime: Infinity,
    retry: false,
    queryFn: () => {
      if (!queueTrack) {
        throw new Error('لا توجد سورة جارية.');
      }
      return loadFullSurahAyahTimings(reciterId, queueTrack.surahNumber);
    },
  });
  const fullSurahTimings = fullSurahTimingsQuery.data ?? null;
  const fullSurahPositionMs = recitationStatus.currentTime * 1000;
  // Before the first ayah (the basmala) the first ayah stays marked.
  const timedAyahNumber = useMemo(() => {
    if (!queueTrack || queueTrack.ayahNumber !== 0 || !fullSurahTimings) {
      return 0;
    }
    let ayahNumber = 1;
    for (const span of fullSurahTimings) {
      if (span.startMs > fullSurahPositionMs) {
        break;
      }
      ayahNumber = span.ayahNumber;
    }
    return ayahNumber;
  }, [fullSurahPositionMs, fullSurahTimings, queueTrack]);
  // Rebuilt only when the ayah changes, so the effects that follow the active
  // ayah do not run on every tick of the player position.
  const activeTrack = useMemo<RecitationTrack | null>(
    () => (queueTrack && timedAyahNumber > 0 ? { ...queueTrack, ayahNumber: timedAyahNumber } : queueTrack),
    [queueTrack, timedAyahNumber],
  );
  const activeAyahId = activeTrack
    ? `ayah-${activeTrack.surahNumber}-${activeTrack.ayahNumber}`
    : null;
  const tasmi3HiddenAyahIds = useMemo(() => {
    // The page is hidden only while a take is actually running: before he
    // starts, the ayahs he selected are on the page as he chose them.
    if (!tasmi3Session || tasmi3Revealed || !tasmi3Started) {
      return [];
    }
    // أثناء التسميع نخفي كلمات المصحف في كل الصفحات ونُبقي أرقام الآيات.
    return ['*'];
  }, [tasmi3Revealed, tasmi3Session, tasmi3Started]);

  // Focus mode: while the recitation is actually playing, the reader keeps the
  // chrome out of the way and follows the reciting ayah alone.
  const isReciting = recitationStatus.playing;

  // Word spans of the reciting surah, used to mark the word being read. They
  // are asked for as soon as a queue is loaded, so the spans are already there
  // by the time the first word sounds. A verse-by-verse reciter carries them in
  // the source; a whole-surah recording carries them inside the app.
  const wordTimingsQuery = useQuery({
    queryKey: ['quran', 'word-timings', reciterId, activeTrack?.surahNumber ?? 0],
    enabled:
      recitationQueue !== null &&
      activeTrack !== null &&
      hasWordTimings(reciterId),
    staleTime: Infinity,
    queryFn: () => {
      if (!activeTrack) {
        throw new Error('لا توجد سورة جارية.');
      }
      return quranContentProvider.getChapterWordTimings(reciterId, activeTrack.surahNumber);
    },
  });

  // The single word being recited right now, resolved from the player position
  // against the spans of the current ayah, then matched to the word on the page.
  const activeWordId = useMemo(() => {
    if (!isReciting || !activeTrack || !page) {
      return null;
    }
    const timings = wordTimingsQuery.data?.get(
      `${activeTrack.surahNumber}:${activeTrack.ayahNumber}`,
    );
    if (!timings || timings.length === 0) {
      return null;
    }
    const positionMs = recitationStatus.currentTime * 1000;
    // The source leaves a few words without a span of their own, so the reader
    // holds the last word that has actually started rather than dropping the
    // mark for a moment and blinking back on at the word after the gap.
    let timing: AyahWordTiming | null = null;
    for (const candidate of timings) {
      if (candidate.startMs <= positionMs && (timing === null || candidate.startMs >= timing.startMs)) {
        timing = candidate;
      }
    }
    if (!timing) {
      return null;
    }
    const ayah = page.ayahs.find(
      (item) =>
        item.surahNumber === activeTrack.surahNumber &&
        item.ayahNumber === activeTrack.ayahNumber,
    );
    if (!ayah) {
      return null;
    }
    // A whole-surah recording was timed by an aligner that counts words its own
    // way, so its spans only stand for the printed words when both lists have
    // the same length; otherwise the ayah frame stays and no word is marked.
    if (usesAlignerWordTimings(reciterId) && timings.length !== ayah.words.length) {
      return null;
    }
    const word = ayah.words.find((candidate) => candidate.position === timing.position);
    return word ? `word-${word.id}` : null;
  }, [activeTrack, isReciting, page, recitationStatus.currentTime, reciterId, wordTimingsQuery.data]);

  // True whenever any audio is running — a single word/ayah file or a full
  // recitation queue. Both take the word tools and the navbar off screen so the
  // page stays clear while the reader listens.
  const isPlayingAudio = playerStatus.playing || recitationStatus.playing;

  // The page of the recited ayah is almost always already mounted (the reader
  // follows one ayah at a time through the current page and its two preloaded
  // neighbours), so it is resolved locally and the source is only asked when
  // the reader has browsed somewhere further away.
  const localAyahPage = useMemo(() => {
    if (!activeTrack) {
      return null;
    }
    return findAyahPage(
      [page, prevPageQuery.data?.page, nextPageQuery.data?.page],
      activeTrack.surahNumber,
      activeTrack.ayahNumber,
    );
  }, [activeTrack, nextPageQuery.data, page, prevPageQuery.data]);

  const localAyahPageQuery = useQuery({
    queryKey: [
      'quran',
      'ayah-page',
      activeTrack?.surahNumber ?? 0,
      activeTrack?.ayahNumber ?? 0,
    ],
    enabled: activeTrack !== null && localAyahPage === null,
    staleTime: Infinity,
    queryFn: () => {
      if (!activeTrack) {
        throw new Error('لا توجد آية جارية.');
      }
      return quranCache.getPageNumberForAyah(
        activeTrack.surahNumber,
        activeTrack.ayahNumber,
      );
    },
  });

  const recitationFollowPage = localAyahPage ?? localAyahPageQuery.data ?? null;

  // The reader is pulled to the recited ayah's page only when the ayah itself
  // changes, never when the page changes, so turning away by hand is allowed
  // until the reciter moves on.
  const activePageRef = useRef<number | null>(activePageNumber);
  useEffect(() => {
    activePageRef.current = activePageNumber;
  }, [activePageNumber]);
  useEffect(() => {
    if (recitationFollowPage === null || activePageRef.current === recitationFollowPage) {
      return;
    }
    setPageNumber(recitationFollowPage);
  }, [recitationFollowPage]);

  const rememberReadingPosition = useCallback((
    surahNumber: number,
    ayahNumber: number,
    currentPageNumber: number,
  ) => {
    const position = { surahNumber, ayahNumber, pageNumber: currentPageNumber };
    saveLastReadingPosition(database, position)
      .then((history) => {
        queryClient.setQueryData(['reading', 'last-position'], position);
        // The home card swipes through these places, so it is kept current from
        // the same write that moves the reading position.
        queryClient.setQueryData(['reading', 'position-history'], history);
      })
      .catch((error: unknown) => {
        setNavigationError(
          friendlyError(error, 'تعذر حفظ موضع القراءة.'),
        );
      });
  }, [database, queryClient, setNavigationError]);

  // A page counts as read once it has stayed open for a few seconds, so
  // flipping quickly through pages does not fill the khatma bar.
  const shownPageNumber = page && page.pageNumber === activePageNumber ? page.pageNumber : null;
  useEffect(() => {
    if (shownPageNumber === null) {
      return;
    }
    const timer = setTimeout(() => {
      recordPageRead(database, shownPageNumber, toDateKey(new Date()))
        .then((history) => queryClient.setQueryData(['reading', 'history'], history))
        .catch((error: unknown) => console.error('تعذر تسجيل الصفحة المقروءة.', error));
    }, 8_000);
    return () => clearTimeout(timer);
  }, [database, queryClient, shownPageNumber]);

  // "Reached here": marks the page of the selected ayah in a khatma. With more
  // than one khatma running, a small window asks which one first.
  const markKhatmaAt = useCallback(
    async (
      khatmaId: string | null,
      pageToMark: number,
      stoppedAt: { surahNumber: number; ayahNumber: number } | null,
    ): Promise<string | void> => {
    const today = toDateKey(new Date());
    const result = await markKhatmaReached(database, pageToMark, today, stoppedAt, khatmaId);
    if (result === null) {
      return 'ابدأ ختمة من الشاشة الرئيسية أولاً.';
    }
    queryClient.setQueryData(['khatmas'], result.list);
    if (result.kind === 'unchanged') {
      return result.reason === 'needs-ayah'
        ? 'الختمة العكسية بتتحسب بالآية: اضغط على الآية اللي وقفت عندها وبعدين "وصلت هنا".'
        : result.reason === 'outside'
        ? 'الصفحة أو الآية دي برّه نطاق الختمة.'
        : result.reason === 'same'
          ? 'الصفحة دي متسجلة بالفعل.'
          : 'وصلت لصفحة أبعد من دي بالفعل.';
    }
    setKhatmaUndo({ id: Date.now(), khatmaId: result.khatmaId, page: result.page });
    const status = khatmaStatus(result.khatma, today);
    setKhatmaEvent({
      id: Date.now(),
      from: result.from,
      to: result.to,
      total: status.total,
      page: result.page,
      kind: result.khatma.kind,
      todayDone: status.todayDone,
      perDay: status.perDay,
      hasanat: khatmaHasanat(result.khatma),
    });
    // Hide the word/ayah options so only the celebration shows.
    useReaderSelectionStore.getState().clearSelection();
    return stoppedAt
      ? `تم تسجيل وصولك لآية ${stoppedAt.ayahNumber} في صفحة ${result.page}.`
      : `تم تسجيل وصولك لصفحة ${result.page}.`;
    },
    [database, queryClient, setKhatmaUndo, setKhatmaEvent],
  );

  const markKhatmaHere = useCallback(async (): Promise<string | void> => {
    const pageToMark = shownPageNumber ?? activePageNumber;
    if (pageToMark === null) {
      return 'تعذر تحديد الصفحة.';
    }
    // The last selected ayah is where the reader stopped.
    const current = useReaderSelectionStore.getState().selection;
    const stoppedAt =
      current === null
        ? null
        : {
            surahNumber: current.surahNumber,
            ayahNumber:
              current.type === 'range'
                ? Math.max(...current.ayahs.map((ayah) => ayah.ayahNumber))
                : current.ayah.ayahNumber,
          };
    // Only khatmas whose page range contains this page can be updated from here.
    const running = (await loadKhatmaList(database)).items;
    if (running.length === 0) {
      return 'ابدأ ختمة من الشاشة الرئيسية أولاً.';
    }
    const eligible = running.filter((item) => khatmaRangeHasPage(item.khatma, pageToMark));
    if (eligible.length === 0) {
      return running.length === 1
        ? 'الصفحة دي برّه نطاق الختمة.'
        : 'مفيش ختمة نطاقها يشمل الصفحة دي، فمفيش حاجة تتحدّث.';
    }
    if (eligible.length > 1) {
      setKhatmaPick({ page: pageToMark, ids: eligible.map((item) => item.id), stoppedAt });
      return;
    }
    return markKhatmaAt(eligible[0].id, pageToMark, stoppedAt);
  }, [activePageNumber, database, markKhatmaAt, shownPageNumber, setKhatmaPick]);

  useEffect(() => {
    if (!page || page.pageNumber !== activePageNumber) {
      return undefined;
    }
    // The position writes wait until the strip has settled: a turn commits at
    // the end of its animation, and two database writes plus the query-cache
    // updates they trigger should not compete with the next swipe. Flipping
    // quickly therefore writes once, for the page actually settled on; being
    // killed inside the wait keeps the previous page, one turn behind.
    const timer = setTimeout(() => {
      saveSetting(database, 'reader.lastPage', String(page.pageNumber)).catch((error: unknown) => {
        setNavigationError(
          friendlyError(error, 'تعذر حفظ موضع القراءة.'),
        );
      });
      const firstAyah = page.ayahs[0];
      const isRequestedAyahPage =
        rawAyahNumber !== undefined &&
        startLocationQuery.data === page.pageNumber &&
        rawSurahNumber !== undefined;
      if (isRequestedAyahPage) {
        rememberReadingPosition(
          parseArabicNumber(rawSurahNumber),
          parseArabicNumber(rawAyahNumber),
          page.pageNumber,
        );
      } else if (firstAyah) {
        rememberReadingPosition(firstAyah.surahNumber, firstAyah.ayahNumber, page.pageNumber);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    activePageNumber,
    database,
    page,
    rawAyahNumber,
    rawSurahNumber,
    rememberReadingPosition,
    startLocationQuery.data,
  ]);

  useEffect(() => {
    if (activeTrack && recitationFollowPage !== null) {
      rememberReadingPosition(
        activeTrack.surahNumber,
        activeTrack.ayahNumber,
        recitationFollowPage,
      );
    }
  }, [activeTrack, recitationFollowPage, rememberReadingPosition]);

  useEffect(() => {
    if (!page) {
      return;
    }
    let active = true;
    const repository = new SqliteAnnotationRepository(database);
    repository
      .listHighlightsForAyahs(page.ayahs)
      .then((items) => {
        if (active) {
          setHighlights(items);
          setHighlightError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setHighlightError(
            friendlyError(error, 'تعذر تحميل التمييزات المحفوظة من الجهاز.'),
          );
        }
      });

    return () => {
      active = false;
    };
  }, [database, highlightRevision, page]);

  useEffect(() => {
    if (!page) {
      return;
    }
    let active = true;
    const repository = new SqliteAnnotationRepository(database);
    repository
      .listBookmarksForAyahs(page.ayahs)
      .then((items) => {
        if (active) {
          setBookmarks(
            items.map((bookmark) => ({
              surahNumber: bookmark.surahNumber,
              ayahNumber: bookmark.ayahNumber,
            })),
          );
        }
      })
      .catch(() => {
        /* non-fatal: the page still renders without bookmark markers */
      });

    return () => {
      active = false;
    };
  }, [bookmarkRevision, database, page]);

  useEffect(() => {
    if (!page) {
      return;
    }
    let active = true;
    const repository = new SqliteAnnotationRepository(database);
    repository
      .listSavedWordsForAyahs(page.ayahs)
      .then((items) => {
        if (active) {
          setSavedWords(items);
        }
      })
      .catch(() => {
        /* non-fatal: saved word markers simply stay hidden for this page */
      });

    return () => {
      active = false;
    };
  }, [database, page, savedWordRevision]);

  // Highlights the part of a thematic section that lies on the page in hand:
  // the run is selected so the very ayahs on screen light up.
  const highlightTopicSection = useCallback(
    (section: TopicSection, target: MushafPage) => {
      const sectionAyahs = target.ayahs
        .filter(
          (item) =>
            item.surahNumber === section.surahNumber &&
            item.ayahNumber >= section.startAyah &&
            item.ayahNumber <= section.endAyah,
        )
        .sort((first, second) => first.ayahNumber - second.ayahNumber);
      if (sectionAyahs.length > 0) {
        selectAyahRange(section.surahNumber, sectionAyahs, 'compact');
      }
    },
    [selectAyahRange],
  );

  // Applies the section the reader picked once its page is on screen: the part
  // of the section that falls on that page is selected as a run, which is what
  // lights it up. The page is matched by number so the run is never built from
  // ayahs the reader is not actually looking at.
  useEffect(() => {
    const pending = pendingTopicSection.current;
    if (!pending || !page) {
      return;
    }
    if (page.pageNumber !== pending.pageNumber || page.pageNumber !== activePageNumber) {
      return;
    }
    highlightTopicSection(pending.section, page);
    pendingTopicSection.current = null;
  }, [activePageNumber, highlightTopicSection, page]);

  const hasRecitationQueue = recitationQueue !== null;
  useEffect(() => {
    if (sleepTimerMinutes === null || !hasRecitationQueue) {
      return;
    }
    const timer = setTimeout(() => {
      recitationPlaylist.pause();
      player.pause();
      setSleepTimerMinutes(null);
    }, sleepTimerMinutes * 60_000);
    return () => clearTimeout(timer);
  }, [sleepTimerMinutes, hasRecitationQueue, player, recitationPlaylist]);

  useEffect(() => {
    let active = true;
    setAudioModeAsync({ playsInSilentMode: true }).catch((error: unknown) => {
      if (active) {
        setAudioError(
          friendlyError(error, 'تعذر تهيئة الصوت.'),
        );
      }
    });
    return () => {
      active = false;
      audioRequest.current += 1;
      player.pause();
      recitationPlaylist.pause();
    };
  }, [player, recitationPlaylist]);

  // Repeat and speed are properties of the native players, applied whenever the
  // reader changes them so the next track inherits the current setting.
  useEffect(() => {
    // Repeat is done by the reader (see the end-of-queue effect), not by the
    // native loop: the native wrap-around reloads the first file and leaves the
    // bar stuck on "preparing" for a moment.
    recitationPlaylist.loop = 'none';
    player.loop = false;
  }, [player, recitationPlaylist]);

  useEffect(() => {
    recitationPlaylist.playbackRate = playbackRate;
    player.setPlaybackRate(playbackRate);
  }, [playbackRate, player, recitationPlaylist]);

  const onAyahPress = useCallback((
    surahNumber: number,
    ayahNumber: number,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => {
    if (recitationQueue) {
      if (gesture === 'tap') {
        togglePlayerChrome();
      }
      return;
    }
    const ayah = page?.ayahs.find(
      (item) => item.surahNumber === surahNumber && item.ayahNumber === ayahNumber,
    );
    if (!ayah) {
      setInteractionError('تعذر مطابقة الآية مع بيانات صفحة المصحف.');
      return;
    }
    const current = useReaderSelectionStore.getState().selection;
    if (gesture === 'tap') {
      if (
        !current ||
        current.surahNumber !== surahNumber ||
        (current.type !== 'ayah' && current.type !== 'range')
      ) {
        // A lone tap that does not extend an existing ayah selection toggles
        // the chrome: picking a verse stays on the long press.
        toggleChrome();
        return;
      }
    }
    if (gesture === 'longPress' && current?.type === 'range') {
      return;
    }
    if (page) {
      rememberReadingPosition(surahNumber, ayahNumber, page.pageNumber);
      setSelectionAnchorPage(page.pageNumber);
    }
    audioRequest.current += 1;
    player.pause();
    setInteractionError(null);
    setSelectionAnchor(rect);

    // A second tap on another ayah of the same surah stretches the selection
    // into a run, so ayah 3 followed by ayah 5 selects 3–5 as one frame. The run
    // is built from ayah numbers, not from the page in hand: the second tap may
    // land several pages later, and the ayah the run started from must stay its
    // start so playback and the khatma begin where he actually began.
    const anchorAyah =
      current && current.surahNumber === surahNumber && current.type !== 'word'
        ? current.type === 'ayah'
          ? current.ayah.ayahNumber
          : current.startAyah
        : null;
    // A tap inside the run only brings the bar back over that ayah: the run is
    // already what he picked, so the tap must never shrink it.
    if (
      current?.type === 'range' &&
      current.surahNumber === surahNumber &&
      ayahNumber >= current.startAyah &&
      ayahNumber <= current.endAyah
    ) {
      return;
    }
    if (anchorAyah !== null && anchorAyah !== ayahNumber && page) {
      useReaderSelectionStore.getState().restoreSelection(
        extendSelectionRange(
          current,
          surahNumber,
          anchorAyah,
          ayahNumber,
          page.ayahs,
          'compact',
        ),
      );
      return;
    }

    selectAyah(surahNumber, ayah, 'compact');
  }, [page, player, recitationQueue, rememberReadingPosition, selectAyah, toggleChrome, togglePlayerChrome, setInteractionError, setSelectionAnchorPage, setSelectionAnchor]);

  const onWordPress = useCallback((
    surahNumber: number,
    ayahNumber: number,
    wordId: string,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => {
    if (recitationQueue) {
      if (gesture === 'tap') {
        togglePlayerChrome();
      }
      return;
    }
    // While an ayah or a run of ayahs is already selected, a press on a word
    // means the ayah that word sits in rather than the word itself: the reader
    // is pointing at a verse, not at one of its words. Handing it to the ayah
    // handler lets the press close the run, exactly as tapping any other ayah
    // would, so a word never needs the reader to aim at the ayah head instead.
    const current = useReaderSelectionStore.getState().selection;
    if (
      current &&
      current.surahNumber === surahNumber &&
      (current.type === 'ayah' || current.type === 'range')
    ) {
      onAyahPress(surahNumber, ayahNumber, rect, 'tap');
      return;
    }
    if (gesture !== 'longPress') {
      // Same as the ayah head: a single tap toggles the chrome, while the long
      // press picks the word itself.
      toggleChrome();
      return;
    }
    const ayah = page?.ayahs.find(
      (item) => item.surahNumber === surahNumber && item.ayahNumber === ayahNumber,
    );
    const word = ayah?.words.find((item) => item.id === wordId);
    if (!ayah || !word) {
      setInteractionError('تعذر مطابقة الكلمة مع بيانات صفحة المصحف.');
      return;
    }
    if (page) {
      rememberReadingPosition(surahNumber, ayahNumber, page.pageNumber);
      setSelectionAnchorPage(page.pageNumber);
    }
    audioRequest.current += 1;
    player.pause();
    setInteractionError(null);
    setSelectionAnchor(rect);
    selectWord(surahNumber, ayah, word, 'compact');
  }, [
    onAyahPress,
    page,
    player,
    recitationQueue,
    rememberReadingPosition,
    selectWord,
    toggleChrome,
    togglePlayerChrome,
    setInteractionError, setSelectionAnchorPage, setSelectionAnchor,
  ]);

  /**
   * Swaps the playlist contents for a freshly built queue and starts it. When
   * `resumeTrack` is given playback picks up from that same ayah, which is how
   * a mid-recitation reciter change keeps the reader on the same verse.
   */
  const loadRecitationQueue = useCallback((
    queue: RecitationQueue,
    resumeTrack: RecitationTrack | null,
    requestedRepeatCount = ayahRepeatCount,
    shouldPlay = true,
  ) => {
    const repeatCount = resolveAyahRepeatCount(queue.tracks, requestedRepeatCount);
    if (repeatCount !== ayahRepeatCount) {
      setAyahRepeatCount(repeatCount);
    }
    recitationPlaylist.pause();
    recitationPlaylist.clear();
    for (const track of queue.tracks) {
      for (let repetition = 0; repetition < repeatCount; repetition += 1) {
        // The playlist bridge expects a source object; a bare URL string reaches
        // the native side as a raw value and is rejected.
        recitationPlaylist.add({ uri: track.url });
      }
    }
    recitationPlaylist.loop = 'none';
    recitationPlaylist.playbackRate = playbackRate;
    setRecitationQueue(queue);
    // A fresh queue always brings the floating player back into view, even if
    // the reader had tucked the previous one away.
    playerHiddenRef.current = false;
    setPlayerHidden(false);
    const resumeTrackIndex = resumeTrack
      ? queue.tracks.findIndex(
          (track) =>
            track.surahNumber === resumeTrack.surahNumber &&
            track.ayahNumber === resumeTrack.ayahNumber,
        )
      : -1;
    if (resumeTrackIndex >= 0) {
      recitationPlaylist.skipTo(resumeTrackIndex * repeatCount);
    }
    if (queue.seek) {
      // The jump waits until the file has loaded; the effect below plays.
      pendingSeekRef.current = queue.seek.startMs;
      seekArmedRef.current = false;
      return;
    }
    pendingSeekRef.current = null;
    if (shouldPlay) {
      recitationPlaylist.play();
    }
  }, [ayahRepeatCount, playbackRate, recitationPlaylist, setAyahRepeatCount, setRecitationQueue, setPlayerHidden]);

  const selectAyahRepeatCount = useCallback((nextRepeatCount: number) => {
    if (
      !recitationQueue ||
      recitationQueue.tracks.some((track) => track.ayahNumber <= 0)
    ) {
      return;
    }
    const repeatOptions = getAvailableAyahRepeatCounts(recitationQueue.tracks.length);
    if (repeatOptions.length < 2) {
      return;
    }
    if (nextRepeatCount === ayahRepeatCount || !repeatOptions.includes(nextRepeatCount)) {
      return;
    }
    const currentTrackIndex = Math.floor(recitationStatus.currentIndex / ayahRepeatCount);
    const currentTrack = recitationQueue.tracks[currentTrackIndex] ?? null;
    setAyahRepeatCount(nextRepeatCount);
    loadRecitationQueue(
      recitationQueue,
      currentTrack,
      nextRepeatCount,
      recitationStatus.playing || recitationStatus.isBuffering,
    );
  }, [
    ayahRepeatCount,
    loadRecitationQueue,
    recitationQueue,
    recitationStatus.currentIndex,
    recitationStatus.isBuffering,
    recitationStatus.playing,
    setAyahRepeatCount,
  ]);

  const skipRecitationAyah = useCallback((step: -1 | 1) => {
    if (!recitationQueue || recitationQueue.tracks.length === 0) {
      return;
    }
    const currentTrackIndex = Math.floor(recitationStatus.currentIndex / ayahRepeatCount);
    let nextTrackIndex = currentTrackIndex + step;
    if (nextTrackIndex < 0 || nextTrackIndex >= recitationQueue.tracks.length) {
      if (repeatMode !== 'all') {
        return;
      }
      nextTrackIndex = (nextTrackIndex + recitationQueue.tracks.length) % recitationQueue.tracks.length;
    }
    recitationPlaylist.skipTo(nextTrackIndex * ayahRepeatCount);
  }, [
    ayahRepeatCount,
    recitationPlaylist,
    recitationQueue,
    recitationStatus.currentIndex,
    repeatMode,
  ]);

  /**
   * Loads a scope into the recitation playlist and starts it. Shared by the
   * duration picker and by playing a selected run of ayahs straight from the
   * word/ayah tools.
   */
  // Verse keys of a page from the copy stored on the device, so "play from here"
  // never needs the network just to learn which ayahs are on the page.
  const pageVerseKeys = useCallback(
    async (pageNumber: number): Promise<string[]> => {
      const cached = await new MushafPageCache(database).getPage(pageNumber);
      return cached.page.ayahs.map((ayah) => `${ayah.surahNumber}:${ayah.ayahNumber}`);
    },
    [database],
  );

  const runRecitation = useCallback(async (scope: RecitationScope) => {
    const requestId = (audioRequest.current += 1);
    stopCardWordAudio();
    player.pause();
    // The queue builder knows which scopes a reciter can play: a whole-surah
    // recording with ayah timings plays any range inside it, from its first
    // ayah to its last.
    const queue = await buildRecitationQueue(reciterId, scope, { pageVerseKeys });
    queue.tracks = resolveOfflineTracks(reciterId, queue.tracks);
    // The recording the player opens on is fetched before it plays when it is
    // not on the device yet, so the ring around the reciter photo fills with a
    // real percentage instead of the player sitting on an open-ended wait. The
    // file it leaves behind is the one the offline download keeps, so that ayah
    // stays on the device afterwards.
    const firstTrack = queue.tracks[0];
    // An ayah that plays as a window inside a longer recording is streamed, not
    // fetched whole: the file runs for most of an hour, and the player only has
    // to jump into it. Fetching it first is what left the play button spinning
    // for minutes on a whole surah.
    const windowedTrack = firstTrack !== undefined && firstTrack.startMs !== undefined;
    if (
      firstTrack &&
      !windowedTrack &&
      firstTrack.ayahNumber > 0 &&
      !isStoredTrackUri(firstTrack.url)
    ) {
      setRecitationLoad({ preparing: true, percent: null });
      let reportedPercent: number | null = null;
      try {
        const stored = await downloadRecitationTrack(reciterId, firstTrack, {
          onProgress: (progress) => {
            const percent = downloadPercent(progress);
            if (percent === reportedPercent) {
              return;
            }
            reportedPercent = percent;
            setRecitationLoad({ preparing: percent === null, percent });
          },
        });
        firstTrack.url = stored.uri;
      } catch {
        // The stream is still worth trying: it is what the player did before,
        // and it reports a real error if the connection is gone too.
      } finally {
        setRecitationLoad(null);
      }
      if (requestId !== audioRequest.current) {
        // Another recitation was started while this one was downloading.
        return;
      }
    }
    loadRecitationQueue(queue, null);
  }, [loadRecitationQueue, pageVerseKeys, player, reciterId, stopCardWordAudio, setRecitationLoad]);

  const startTasmi3 = useCallback((requestedScope: RecitationScope) => {
    const selectedScope =
      requestedScope.type === 'pageRange' &&
      requestedScope.fromPage === requestedScope.toPage &&
      selection?.type === 'ayah'
        ? {
            type: 'ayah',
            surahNumber: selection.surahNumber,
            ayahNumber: selection.ayah.ayahNumber,
          } as RecitationScope
        : requestedScope.type === 'pageRange' &&
            requestedScope.fromPage === requestedScope.toPage &&
            selection?.type === 'range'
          ? {
              type: 'ayahRange',
              surahNumber: selection.surahNumber,
              fromAyah: selection.startAyah,
              toAyah: selection.endAyah,
            } as RecitationScope
          : requestedScope;
    // Memorisation mode reads the page already on screen, so it never fetches
    // audio and therefore works with no connection.
    audioRequest.current += 1;
    player.pause();
    recitationPlaylist.pause();
    setTasmi3Session(selectedScope);
    setTasmi3Started(false);
    setTasmi3Revealed(false);
    setTasmi3Word(null);
    setTasmi3Feedback({});
    setScopeDialogOpen(false);
    useReaderSelectionStore.getState().clearSelection();
    // Memorisation mode hides its ayahs, so the chrome goes away with them.
    hideNavbar();
  }, [hideNavbar, player, recitationPlaylist, selection, setTasmi3Session, setTasmi3Started, setTasmi3Revealed, setTasmi3Word, setTasmi3Feedback, setScopeDialogOpen]);

  /**
   * What memorisation listens to: the ayahs he selected, and nothing else. With
   * no selection it is the ayat of the page he is looking at. There is no scope
   * to choose in the sheet, because he has already chosen it on the page.
   */
  const tasmi3Scope = useCallback((): RecitationScope | null => {
    if (selection?.type === 'ayah') {
      return {
        type: 'ayah',
        surahNumber: selection.surahNumber,
        ayahNumber: selection.ayah.ayahNumber,
      };
    }
    if (selection?.type === 'range') {
      return {
        type: 'ayahRange',
        surahNumber: selection.surahNumber,
        fromAyah: selection.startAyah,
        toAyah: selection.endAyah,
      };
    }
    if (!page || page.ayahs.length === 0) {
      return null;
    }
    const first = page.ayahs[0];
    const onPage = page.ayahs.filter((ayah) => ayah.surahNumber === first.surahNumber);
    const last = onPage[onPage.length - 1];
    return {
      type: 'ayahRange',
      surahNumber: first.surahNumber,
      fromAyah: first.ayahNumber,
      toAyah: last.ayahNumber,
    };
  }, [page, selection]);

  /**
   * "No connection" on its own left the reader guessing why a downloaded surah
   * still would not play. This says which sheikh it was and whether his
   * recording is on the device at all.
   */
  const offlineRecitationMessage = useCallback(
    (scope: RecitationScope): string => {
      const name = reciters.find((reciter) => reciter.id === reciterId)?.name ?? '';
      const surahNumber = 'surahNumber' in scope ? scope.surahNumber : 0;
      const surah = BUNDLED_SURAH_DIRECTORY.surahs.find((entry) => entry.surahNumber === surahNumber);
      const surahName = surah ? surah.nameArabic : '';
      const who = name ? `تسجيل ${name}` : 'تسجيل هذا القارئ';
      const where = surahName ? ` لسورة ${surahName}` : '';
      return `${who}${where} غير محمّل على جهازك. حمّله من الإعدادات ← تلاوات بلا إنترنت، أو شغّل الإنترنت ثم حاول.`;
    },
    [reciterId, reciters],
  );

  const playSelection = useCallback(async (currentSelection: ReaderSelection) => {
    if (currentSelection.type === 'range') {
      // A run of ayahs is a playlist, not a single file: it is loaded into the
      // recitation player so it can be browsed, repeated and sped up.
      useReaderSelectionStore.getState().clearSelection();
      try {
        await runRecitation({
          type: 'ayahRange',
          surahNumber: currentSelection.surahNumber,
          fromAyah: currentSelection.startAyah,
          toAyah: currentSelection.endAyah,
        });
      } catch (error) {
        // A tap on the page had no error path at all: offline, the recitation
        // simply never started and nothing said why.
        const message = friendlyError(error, 'تعذر تشغيل التلاوة.');
        setInteractionError(
          message === NETWORK_ERROR_MESSAGE
            ? offlineRecitationMessage({
                type: 'ayahRange',
                surahNumber: currentSelection.surahNumber,
                fromAyah: currentSelection.startAyah,
                toAyah: currentSelection.endAyah,
              })
            : message,
        );
      }
      return;
    }

    if (currentSelection.type === 'ayah') {
      // A single ayah is also loaded into the recitation player to provide
      // consistent controls (repeat, speed, reciter info).
      useReaderSelectionStore.getState().clearSelection();
      try {
        await runRecitation({
          type: 'ayah',
          surahNumber: currentSelection.surahNumber,
          ayahNumber: currentSelection.ayah.ayahNumber,
        });
      } catch (error) {
        const message = friendlyError(error, 'تعذر تشغيل التلاوة.');
        setInteractionError(
          message === NETWORK_ERROR_MESSAGE
            ? offlineRecitationMessage({
                type: 'ayah',
                surahNumber: currentSelection.surahNumber,
                ayahNumber: currentSelection.ayah.ayahNumber,
              })
            : message,
        );
      }
      return;
    }

    const requestId = ++audioRequest.current;
    setAudioError(null);
    recitationPlaylist.pause();
    // The player is about to hold a word clip instead of a surah file.
    forgetCardWordSource();
    let audioUrl: string | null;
    if (currentSelection.type === 'word') {
      // Rebuilt from the word's position: the `audio_url` carried by the API
      // drifts one word ahead after every pause mark.
      audioUrl = wordAudioUrl(
        currentSelection.surahNumber,
        currentSelection.ayah.ayahNumber,
        currentSelection.word.position,
      );
    } else {
      // This branch is now only for words or other types if added; ayah is handled above.
      audioUrl = null;
    }

    if (requestId !== audioRequest.current) {
      return;
    }

    if (!audioUrl) {
      throw new Error('لا يتوفر تسجيل صوتي لهذه الكلمة من المصدر.');
    }
    player.replace({ uri: audioUrl });
    player.play();
  }, [forgetCardWordSource, offlineRecitationMessage, player, recitationPlaylist, runRecitation, wordAudioUrl, setInteractionError, setAudioError]);

  const stopAudio = useCallback(() => {
    audioRequest.current += 1;
    player.pause();
  }, [player]);

  const navigateToPage = useCallback((destination: number) => {
    // The page and the selection are committed before playback is touched:
    // stopping the player reaches the native side, and a turn whose page was
    // never set is exactly what left the strip showing a page the rest of the
    // screen did not know about.
    setPageNumber(destination);
    // The selection is deliberately left alone: a run of ayahs picked for a
    // reciter stays picked while the reader turns the page to look something up.
    hideNavbar();
    audioRequest.current += 1;
    stopCardWordAudio();
    player.pause();
  }, [hideNavbar, player, stopCardWordAudio, setPageNumber]);

  const toggleBookmark = useCallback((surahNumber: number, ayahNumber: number) => {
    const repository = new SqliteAnnotationRepository(database);
    const exists = bookmarks.some(
      (bookmark) => bookmark.surahNumber === surahNumber && bookmark.ayahNumber === ayahNumber,
    );
    const action: Promise<unknown> = exists
      ? repository.deleteBookmark(surahNumber, ayahNumber)
      : repository.createBookmark(surahNumber, ayahNumber);
    action
      .then(() => setBookmarkRevision((revision) => revision + 1))
      .catch((error: unknown) => {
        setInteractionError(
          friendlyError(error, 'تعذر تحديث العلامة المرجعية.'),
        );
      });
  }, [bookmarks, database, setBookmarkRevision, setInteractionError]);

  const openAyah = useCallback((surahNumber: number, ayahNumber: number) => {
    quranCache
      .getPageNumberForAyah(surahNumber, ayahNumber)
      .then((destination) => navigateToPage(destination))
      .catch((error: unknown) => {
        setInteractionError(
          friendlyError(error, 'تعذر الانتقال إلى الآية.'),
        );
      });
  }, [navigateToPage, quranCache, setInteractionError]);

  // Opens a documented thematic section: the reader is sent to the page that
  // holds the section's first ayah, and the run is highlighted — right away if
  // that page is already on screen, otherwise once it renders (see the pending
  // section effect above). The overlay stays on, so the section shows on the
  // page after the jump.
  const openTopicSection = useCallback(
    (section: TopicSection) => {
      setTopicsOpen(false);
      quranCache
        .getPageNumberForAyah(section.surahNumber, section.startAyah)
        .then((destination) => {
          if (page && page.pageNumber === destination) {
            highlightTopicSection(section, page);
            return;
          }
          pendingTopicSection.current = { section, pageNumber: destination };
          navigateToPage(destination);
        })
        .catch((error: unknown) => {
          setInteractionError(
            friendlyError(error, 'تعذر الانتقال إلى المقطع.'),
          );
        });
    },
    [highlightTopicSection, navigateToPage, page, quranCache, setTopicsOpen, setInteractionError],
  );

  const toggleSaveWord = useCallback((
    surahNumber: number,
    ayahNumber: number,
    wordId: string,
    wordText: string,
  ) => {
    const repository = new SqliteAnnotationRepository(database);
    const exists = savedWords.some(
      (word) =>
        word.surahNumber === surahNumber &&
        word.ayahNumber === ayahNumber &&
        word.wordId === wordId,
    );
    const action: Promise<unknown> = exists
      ? repository.deleteSavedWord(surahNumber, ayahNumber, wordId)
      : repository.createSavedWord({ surahNumber, ayahNumber, wordId, wordText });
    action
      .then(() => {
        setSavedWordRevision((revision) => revision + 1);
        // The saved-words screen reads the same table through React Query; it
        // has to be told the list changed or it keeps serving its cached copy.
        return queryClient.invalidateQueries({ queryKey: ['annotations', 'saved-words'] });
      })
      .catch((error: unknown) => {
        setInteractionError(
          friendlyError(error, 'تعذر تحديث الكلمات المحفوظة.'),
        );
      });
  }, [database, queryClient, savedWords, setSavedWordRevision, setInteractionError]);

  // The riwaya is chosen inside the recitation dialog. Shubah carries no
  // reciter list yet, so the stored reciter is left alone and comes back with
  // the riwaya; nothing changes the riwaya on its own.
  const selectRewayah = useCallback((nextRewayah: Rewayah) => {
    const preferences = useReaderPreferencesStore.getState();
    preferences.setPreferences(preferences.themePreference, preferences.reciterId, nextRewayah);
    saveSetting(database, 'recitation.riwaya', nextRewayah).catch((error: unknown) => {
      setRecitationError(friendlyError(error, 'تعذر حفظ الرواية المختارة.'));
    });
  }, [database, setRecitationError]);

  const selectReciter = useCallback((nextReciterId: number) => {
    const preferences = useReaderPreferencesStore.getState();
    preferences.setPreferences(preferences.themePreference, nextReciterId);
    saveSetting(database, 'reciterId', String(nextReciterId)).catch((error: unknown) => {
      setRecitationError(
        friendlyError(error, 'تعذر حفظ القارئ المختار.'),
      );
    });
    // A recitation that is already running is rebuilt with the new reciter and
    // picks up from the same ayah, so choosing another voice does not restart
    // the passage from its beginning.
    if (!recitationQueue) {
      return;
    }
    const resumeTrack =
      recitationQueue.tracks[Math.floor(recitationStatus.currentIndex / ayahRepeatCount)] ?? null;
    setRecitationBusy(true);
    buildRecitationQueue(nextReciterId, recitationQueue.scope, { pageVerseKeys })
      .then((queue) => {
        queue.tracks = resolveOfflineTracks(nextReciterId, queue.tracks);
        loadRecitationQueue(queue, resumeTrack);
        setRecitationError(null);
      })
      .catch((error: unknown) => {
        setRecitationError(
          friendlyError(error, 'تعذر تغيير القارئ.'),
        );
      })
      .finally(() => {
        setRecitationBusy(false);
      });
  }, [
    database,
    pageVerseKeys,
    ayahRepeatCount,
    loadRecitationQueue,
    recitationQueue,
    recitationStatus.currentIndex,
    setRecitationError, setRecitationBusy,
  ]);

  const startRecitation = useCallback(async (scope: RecitationScope) => {
    setRecitationBusy(true);
    setRecitationError(null);
    try {
      if (
        isFullSurahReciter(reciterId) &&
        !hasAyahTimings(reciterId) &&
        scope.type !== 'surah'
      ) {
        setRecitationError(
          'هذا القارئ يدعم تشغيل السورة كاملة من بدايتها فقط، ولا يدعم التشغيل آية بآية.',
        );
        return;
      }
      // Focus mode: the word tools and the navbar go away as soon as a
      // recitation starts, leaving the page and the floating player alone.
      useReaderSelectionStore.getState().clearSelection();
      await runRecitation(scope);
      setScopeDialogOpen(false);
    } catch (error) {
      const message = friendlyError(error, 'تعذر تشغيل التلاوة.');
      const shown = message === NETWORK_ERROR_MESSAGE ? offlineRecitationMessage(scope) : message;
      setRecitationError(shown);
      // The dialog that showed the error closes on its own once a scope is
      // picked, and a recitation started from the page's play menu has no
      // dialog at all: without this banner a reciter that has nothing to play
      // for this surah looked like a tap that did nothing.
      if (!scopeDialogOpen && !playMenuOpen) {
        setInteractionError(shown);
      }
    } finally {
      setRecitationBusy(false);
    }
  }, [offlineRecitationMessage, playMenuOpen, reciterId, runRecitation, scopeDialogOpen, setRecitationBusy, setRecitationError, setScopeDialogOpen, setInteractionError]);

  const closeRecitation = useCallback(() => {
    pendingSeekRef.current = null;
    seekArmedRef.current = false;
    recitationPlaylist.pause();
    recitationPlaylist.clear();
    setRecitationQueue(null);
    setRecitationError(null);
  }, [recitationPlaylist, setRecitationQueue, setRecitationError]);

  // The Haram reciter is offered only while the developer switch is on. A
  // reader left sitting on it would hold a reciter that no list carries any
  // more, so the choice goes back to the default the moment the switch is off.
  useEffect(() => {
    if (haramReciterEnabled || reciterId !== HARAM_RECITER_ID) {
      return;
    }
    const preferences = useReaderPreferencesStore.getState();
    preferences.setPreferences(preferences.themePreference, DEFAULT_RECITER_ID);
    saveSetting(database, 'reciterId', String(DEFAULT_RECITER_ID)).catch(() => undefined);
    if (recitationQueue) {
      // Deferred a tick: this effect answers an external switch, and closing
      // the queue synchronously here would cascade a second render.
      setTimeout(closeRecitation, 0);
    }
  }, [closeRecitation, database, haramReciterEnabled, recitationQueue, reciterId]);

  // The floating player belongs to a recitation that is actually running, so it
  // leaves the page on its own once the last selected ayah has been read
  // instead of staying docked with nothing to play. `didJustFinish` is the
  // player's end-of-queue signal and only ever fires with no loop set, so it is
  // watched as an edge: reading it as a steady flag would tear down a freshly
  // loaded queue while the previous flag was still set.
  const recitationEndedRef = useRef(false);
  const seekLoopingRef = useRef(false);

  // Slice of a whole-surah file (one ayah or a run of ayahs): jump to its start
  // once the file is loaded, then stop, or loop when repeat is on, at its end.
  useEffect(() => {
    const startMs = pendingSeekRef.current;
    if (startMs === null || !recitationStatus.isLoaded) {
      return;
    }
    pendingSeekRef.current = null;
    void recitationPlaylist
      .seekTo(startMs / 1000)
      .catch(() => undefined)
      .then(() => {
        seekArmedRef.current = true;
        recitationPlaylist.play();
      });
  }, [recitationPlaylist, recitationStatus.isLoaded]);
  useEffect(() => {
    const seek = recitationQueue?.seek;
    if (!seek || !seekArmedRef.current || !recitationStatus.playing) {
      return;
    }
    if (recitationStatus.currentTime * 1000 < seek.endMs) {
      return;
    }
    if (repeatMode === 'all') {
      // One jump per pass: the position stays past the end for a few ticks until
      // the seek lands, and repeating the jump each tick made the bar stutter.
      if (seekLoopingRef.current) {
        return;
      }
      seekLoopingRef.current = true;
      void recitationPlaylist
        .seekTo(seek.startMs / 1000)
        .catch(() => undefined)
        .then(() => {
          setTimeout(() => {
            seekLoopingRef.current = false;
          }, 400);
        });
      return;
    }
    seekArmedRef.current = false;
    recitationPlaylist.pause();
    setTimeout(closeRecitation, 0);
  }, [
    closeRecitation,
    recitationPlaylist,
    recitationQueue,
    recitationStatus.currentTime,
    recitationStatus.playing,
    repeatMode,
  ]);
  useEffect(() => {
    if (!recitationStatus.didJustFinish) {
      recitationEndedRef.current = false;
      return;
    }
    if (recitationEndedRef.current) {
      return;
    }
    recitationEndedRef.current = true;
    if (repeatMode === 'all' && recitationQueue && recitationQueue.tracks.length > 0) {
      // Repeat: start the queue over from its first ayah, same player, no reload.
      if (recitationQueue.seek) {
        void recitationPlaylist
          .seekTo(recitationQueue.seek.startMs / 1000)
          .catch(() => undefined)
          .then(() => recitationPlaylist.play());
        return;
      }
      recitationPlaylist.skipTo(0);
      recitationPlaylist.play();
      return;
    }
    // The finish signal comes from the native player; the queue is closed a
    // tick later instead of cascading a render out of this effect.
    setTimeout(closeRecitation, 0);
  }, [closeRecitation, recitationStatus.didJustFinish, repeatMode, recitationQueue, recitationPlaylist]);

  // A file that holds one ayah among many (the Haram prayers) is played as a
  // window: the player jumps to the ayah once its file loads and leaves it at
  // the ayah's end, so tapping an ayah plays that ayah alone.
  const recitationTrackIndex =
    recitationQueue && recitationStatus.currentIndex >= 0
      ? Math.floor(recitationStatus.currentIndex / Math.max(1, ayahRepeatCount))
      : -1;
  const recitationTrackWindow =
    recitationQueue && recitationTrackIndex >= 0
      ? recitationQueue.tracks[recitationTrackIndex] ?? null
      : null;
  const recitationTrackStartMs = recitationTrackWindow?.startMs ?? null;
  const recitationTrackEndMs = recitationTrackWindow?.endMs ?? null;

  useEffect(() => {
    if (recitationTrackStartMs === null || !recitationStatus.isLoaded) {
      return;
    }
    // The play that the queue loader asks for lands before the native side has
    // an item to play, and is lost: the player then sits docked on the ayah with
    // an empty bar and never starts. Asking again once the file is loaded, after
    // the jump to the ayah, is what actually starts a windowed recording.
    void recitationPlaylist
      .seekTo(recitationTrackStartMs / 1000)
      .catch(() => undefined)
      .then(() => {
        recitationPlaylist.play();
      });
  }, [
    recitationPlaylist,
    recitationStatus.currentIndex,
    recitationStatus.isLoaded,
    recitationTrackStartMs,
  ]);

  // A windowed recording that never loads leaves the player docked on the ayah
  // with an empty bar and nothing said. Silence there looks like a dead button,
  // so after a few seconds the reader is told what happened instead.
  useEffect(() => {
    if (!recitationQueue || recitationTrackStartMs === null || recitationStatus.isLoaded) {
      return;
    }
    const timer = setTimeout(() => {
      setInteractionError(
        'تعذر تشغيل هذا التسجيل من الحرم. تأكد من الاتصال وحاول مرة أخرى، أو اختر قارئًا آخر.',
      );
    }, 12000);
    return () => clearTimeout(timer);
  }, [recitationQueue, recitationTrackStartMs, recitationStatus.isLoaded]);

  /**
   * The dock's play button. A windowed ayah is a slice of a long file, so
   * pressing play outside that slice (before it, or after it ended) jumps back
   * to the ayah's own start instead of playing the prayer from its beginning.
   */
  const toggleRecitationPlay = useCallback(() => {
    if (recitationStatus.playing) {
      recitationPlaylist.pause();
      return;
    }
    const startMs = recitationTrackStartMs;
    const endMs = recitationTrackEndMs;
    const positionMs = recitationStatus.currentTime * 1000;
    const outsideWindow =
      startMs !== null &&
      (positionMs < startMs - 500 || (endMs !== null && positionMs >= endMs - 60));
    if (outsideWindow && startMs !== null) {
      void recitationPlaylist
        .seekTo(startMs / 1000)
        .catch(() => undefined)
        .then(() => {
          recitationPlaylist.play();
        });
      return;
    }
    recitationPlaylist.play();
  }, [
    recitationPlaylist,
    recitationStatus.currentTime,
    recitationStatus.playing,
    recitationTrackEndMs,
    recitationTrackStartMs,
  ]);

  useEffect(() => {
    if (recitationTrackEndMs === null || !recitationStatus.playing) {
      return;
    }
    if (recitationStatus.currentTime * 1000 < recitationTrackEndMs - 60) {
      return;
    }
    const nextTrack = recitationStatus.currentIndex + 1;
    if (nextTrack < recitationStatus.trackCount) {
      recitationPlaylist.skipTo(nextTrack);
      return;
    }
    if (repeatMode === 'all') {
      // Repeating: wind the same window back to its start. The track does not
      // change, so the seek above would not fire on its own.
      if (recitationTrackStartMs !== null) {
        void recitationPlaylist.seekTo(recitationTrackStartMs / 1000).catch(() => undefined);
      } else {
        recitationPlaylist.skipTo(0);
        recitationPlaylist.play();
      }
      return;
    }
    // As above: the window's end is a native-player event, so the queue
    // closes a tick later rather than synchronously inside the effect.
    setTimeout(closeRecitation, 0);
  }, [
    closeRecitation,
    recitationPlaylist,
    recitationStatus.currentIndex,
    recitationStatus.currentTime,
    recitationStatus.playing,
    recitationStatus.trackCount,
    recitationTrackEndMs,
    recitationTrackStartMs,
    repeatMode,
  ]);

  // Safety net for a one-track queue: if the player stops at the very end of the
  // last file without reporting `didJustFinish`, the bar would stay docked with
  // nothing to play. Once playback has sat stopped at the end for a second, it
  // is treated as finished (repeat restarts it, otherwise the bar leaves).
  useEffect(() => {
    if (
      !recitationQueue ||
      recitationQueue.seek ||
      recitationStatus.playing ||
      recitationStatus.isBuffering ||
      recitationStatus.duration <= 0 ||
      recitationStatus.currentTime < recitationStatus.duration - 0.35 ||
      recitationStatus.currentIndex < recitationStatus.trackCount - 1
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (repeatMode === 'all') {
        recitationPlaylist.skipTo(0);
        recitationPlaylist.play();
        return;
      }
      closeRecitation();
    }, 1000);
    return () => clearTimeout(timer);
  }, [
    closeRecitation,
    recitationPlaylist,
    recitationQueue,
    recitationStatus.currentIndex,
    recitationStatus.currentTime,
    recitationStatus.duration,
    recitationStatus.isBuffering,
    recitationStatus.playing,
    recitationStatus.trackCount,
    repeatMode,
  ]);

  // Reported by the page itself when a tap misses every word and ayah. With a
  // recitation queue loaded the tap tucks the floating player away — or brings
  // it back — so the verse underneath can be read while the reciter goes on.
  // Otherwise it toggles the chrome. Because the report comes from inside the
  // page, a tap on another ayah is never read as a dismissal and can still
  // stretch the selection into a range.
  const handleBackgroundPress = useCallback(() => {
    if (recitationQueue) {
      useReaderSelectionStore.getState().clearSelection();
      togglePlayerChrome();
      return;
    }
    toggleChrome();
  }, [recitationQueue, toggleChrome, togglePlayerChrome]);

  const handlePageTurn = useCallback((targetPageNumber: number) => {
    // The strip only turns to a page that is mounted and painted, and it has
    // already finished the animation by the time this runs, so the turn is
    // committed as-is. Refusing it here — an open word selection, a page whose
    // data was still loading — is what used to make the page slide back on its
    // own a moment after the reader had turned it.
    if (navigationOpen) {
      return;
    }
    if (!Number.isInteger(targetPageNumber) || targetPageNumber < 1 || targetPageNumber > 604) {
      return;
    }
    navigateToPage(targetPageNumber);
  }, [navigateToPage, navigationOpen]);

  // True when the page in front of the reader carries the selected ayahs. The
  // toolbar is only meaningful there: on another page its anchor would float
  // over unrelated text, so it steps aside while the selection itself stays.
  const selectionOnPage = useMemo(() => {
    if (!selection || !page) {
      return false;
    }
    return page.ayahs.some((ayah) =>
      selectionCoversAyah(selection, ayah.surahNumber, ayah.ayahNumber),
    );
  }, [page, selection]);

  // A run can cross a page break, and only the pages the reader has opened have
  // their ayahs in hand. Every page that arrives adds its own ayahs to the run,
  // so the highlight follows him from page to page and the run stays whole.
  useEffect(() => {
    if (!page || !selection) {
      return;
    }
    const next = withPageAyahs(selection, page.ayahs);
    if (next) {
      useReaderSelectionStore.getState().restoreSelection(next);
    }
  }, [page, selection]);

  const selectedElementIds = useMemo<string[] | null>(() => {
    if (!selection) {
      return null;
    }
    if (selection.type === 'word') {
      return [`word-${selection.word.id}`];
    }
    if (selection.type === 'ayah') {
      return [`ayah-${selection.surahNumber}-${selection.ayah.ayahNumber}`];
    }
    return selection.ayahs.map((ayah) => `ayah-${selection.surahNumber}-${ayah.ayahNumber}`);
  }, [selection]);

  // The thematic sections that fall on the page in hand, each with its own
  // colour, so pressing the layers button tints the very ayahs on screen and
  // the reader can see at a glance which ayahs belong together. Only the part
  // of a section printed on this page is banded; the rest shows on its page.
  const topicBands = useMemo<TopicBand[]>(() => {
    if (!topicOverlayOn || !page) {
      return EMPTY_TOPIC_BANDS;
    }
    const grouped = new Map<string, { section: TopicSection; ayahIds: string[] }>();
    for (const ayah of page.ayahs) {
      const section = getSectionContainingAyah(ayah.surahNumber, ayah.ayahNumber);
      if (!section) {
        continue;
      }
      const ayahId = `ayah-${ayah.surahNumber}-${ayah.ayahNumber}`;
      const existing = grouped.get(section.id);
      if (existing) {
        existing.ayahIds.push(ayahId);
      } else {
        grouped.set(section.id, { section, ayahIds: [ayahId] });
      }
    }
    return [...grouped.values()].map(({ section, ayahIds }) => ({
      id: section.id,
      color: TOPIC_BAND_COLORS[topicSectionColorIndex(section)],
      ayahIds,
    }));
  }, [page, topicOverlayOn]);

  // The ayat on screen, as the pages the tafsir viewer swipes through.
  const tafsirPageAyahs = useMemo(
    () =>
      (page?.ayahs ?? []).map((ayah) => ({
        surahNumber: ayah.surahNumber,
        surahName:
          page?.surahs.find((surah) => surah.surahNumber === ayah.surahNumber)?.nameArabic ?? '',
        ayahNumber: ayah.ayahNumber,
        text: ayah.words.map((word) => word.textUthmani).join(' '),
      })),
    [page],
  );

  // Every ayah the selection covers, by number: a run that spans pages counts
  // and toggles all of them, not only the ones whose text is loaded.
  const selectedAyahReferences = useMemo<AyahReference[]>(() => {
    if (!selection) {
      return [];
    }
    return rangeAyahNumbers(selection).map((ayahNumber) => ({
      surahNumber: selection.surahNumber,
      ayahNumber,
    }));
  }, [selection]);
  const activeKhatma = khatmaQuery.data ? (activeEntry(khatmaQuery.data)?.khatma ?? null) : null;
  const currentKhatmaPage = shownPageNumber ?? activePageNumber;
  const isDailyReadingComplete =
    selectedAyahReferences.length > 0 &&
    currentKhatmaPage !== null &&
    khatmaQuery.data != null &&
    khatmaQuery.data.items.some((item) => khatmaRangeHasPage(item.khatma, currentKhatmaPage)) &&
    khatmaQuery.data.items
      .filter((item) => khatmaRangeHasPage(item.khatma, currentKhatmaPage))
      .every((item) => khatmaCoversPage(item.khatma, currentKhatmaPage));

  const isBookmarked = selection
    ? selection.type === 'range'
      ? bookmarks.some(
          (bookmark) =>
            bookmark.surahNumber === selection.surahNumber &&
            bookmark.ayahNumber >= selection.startAyah &&
            bookmark.ayahNumber <= selection.endAyah,
        )
      : bookmarks.some(
          (bookmark) =>
            bookmark.surahNumber === selection.surahNumber &&
            bookmark.ayahNumber === selection.ayah.ayahNumber,
        )
    : false;

  const isWordSaved =
    selection && selection.type === 'word'
      ? savedWords.some(
          (word) =>
            word.surahNumber === selection.surahNumber &&
            word.ayahNumber === selection.ayah.ayahNumber &&
            word.wordId === selection.word.id,
        )
      : false;

  const currentSurahName =
    page?.surahs.find((surah) => surah.surahNumber === selection?.surahNumber)?.nameArabic ??
    page?.surahs[0]?.nameArabic ??
    'المصحف';

  const currentAyahNumber = selection
    ? selection.type === 'range'
      ? selection.startAyah
      : selection.ayah.ayahNumber
    : page?.ayahs[0]?.ayahNumber ?? 1;

  // The verse the long-press play menu is opened on: the selected one when
  // there is a selection, otherwise the first verse of the page on screen.
  const playMenuSurahNumber =
    selection?.surahNumber ?? page?.surahs[0]?.surahNumber ?? 1;
  const playMenuAyahNumber = selection
    ? selection.type === 'range'
      ? selection.startAyah
      : selection.ayah.ayahNumber
    : page?.ayahs[0]?.ayahNumber ?? 1;
  const playMenuSurahName =
    page?.surahs.find((surah) => surah.surahNumber === playMenuSurahNumber)?.nameArabic ??
    currentSurahName;

  const openPlayMenu = useCallback(() => {
    setRecitationError(null);
    setPlayMenuOpen(true);
  }, [setRecitationError, setPlayMenuOpen]);

  /** Turns one of the long-press menu options into the recitation it starts. */
  const handlePlayScope = useCallback(
    (choice: PlayScopeChoice) => {
      setPlayMenuOpen(false);
      const surahNumber = playMenuSurahNumber;
      const lastAyah =
        (directoryQuery.data ?? BUNDLED_SURAH_DIRECTORY).surahs.find((surah) => surah.surahNumber === surahNumber)
          ?.ayahCount ?? playMenuAyahNumber;
      if (choice === 'from-surah-start') {
        void startRecitation({ type: 'surah', surahNumber });
        return;
      }
      if (choice === 'from-page-start') {
        const pageAyahNumbers = (page?.ayahs ?? [])
          .filter((ayah) => ayah.surahNumber === surahNumber)
          .map((ayah) => ayah.ayahNumber);
        const fromAyah =
          pageAyahNumbers.length > 0 ? Math.min(...pageAyahNumbers) : playMenuAyahNumber;
        void startRecitation({ type: 'ayahRange', surahNumber, fromAyah, toAyah: lastAyah });
        return;
      }
      void startRecitation({
        type: 'ayahRange',
        surahNumber,
        fromAyah: playMenuAyahNumber,
        toAyah: lastAyah,
      });
    },
    [directoryQuery.data, page, playMenuAyahNumber, playMenuSurahNumber, startRecitation, setPlayMenuOpen],
  );

  const navigateTo = useCallback(async (mode: NavigationMode, rawValue: string) => {
    const value = parseArabicNumber(rawValue);
    setNavigationError(null);
    setNavigationBusy(true);
    try {
      if (!Number.isInteger(value)) {
        throw new RangeError('أدخل رقمًا صحيحًا للانتقال.');
      }
      let destination: number;
      if (mode === 'page') {
        if (value < 1 || value > 604) {
          throw new RangeError('رقم الصفحة يجب أن يكون بين ١ و٦٠٤.');
        }
        destination = value;
      } else if (mode === 'surah') {
        if (value < 1 || value > 114) {
          throw new RangeError('رقم السورة يجب أن يكون بين ١ و١١٤.');
        }
        destination = await quranCache.getPageNumberForSurah(value);
      } else {
        if (value < 1 || value > 30) {
          throw new RangeError('رقم الجزء يجب أن يكون بين ١ و٣٠.');
        }
        destination = await quranCache.getPageNumberForJuz(value);
      }
      navigateToPage(destination);
      setNavigationOpen(false);
      setNavigationValue('');
    } catch (error) {
      setNavigationError(
        friendlyError(error, 'تعذر الانتقال إلى الموضع المطلوب.'),
      );
    } finally {
      setNavigationBusy(false);
    }
  }, [navigateToPage, quranCache, setNavigationError, setNavigationBusy, setNavigationOpen, setNavigationValue]);

  // Playback takes the page over: the chrome slides away when playback starts,
  // so the reciting ayah and the floating player stand alone. Only the start of
  // playback does this, so a tap that brings the navbar back during playback
  // is not undone straight away.
  const wasPlayingAudioRef = useRef(false);
  useEffect(() => {
    const started = isPlayingAudio && !wasPlayingAudioRef.current;
    wasPlayingAudioRef.current = isPlayingAudio;
    if (started && navVisible) {
      // Avoid calling setState synchronously during render/effect to satisfy
      // strict lint rules, especially since hideNavbar starts an animation.
      const task = requestAnimationFrame(() => {
        hideNavbar();
      });
      return () => cancelAnimationFrame(task);
    }
  }, [isPlayingAudio, navVisible, hideNavbar]);

  const initialError = startLocationQuery.error;
  const pageError = pageQuery.error;
  const pageLoading = startLocationQuery.isPending || activePageNumber === null || pageQuery.isPending;
  const noInitialPage = initialError || pageError;

  // The intro tour walks the reader: the page first, then the two floating
  // buttons, then the top bar. Those controls live inside the chrome, so the
  // tour raises the chrome itself when it reaches them.
  const navAnchor = useTourAnchor('reader-nav');
  const selectZoneAnchor = useTourAnchor('reader-select-zone');
  const tajweedAnchor = useTourAnchor('reader-tajweed');
  const shubaAnchor = useTourAnchor('reader-shuba');
  // Everything the tour needs from this screen lives in ReaderTourBridge below:
  // it subscribes to the tour and reacts, without re-rendering the page view on
  // every step.
  useChapterAutoStart('reader', !pageLoading && !noInitialPage);
  const directory = directoryQuery.data;
  const visibleAudioError =
    audioError ??
    (playerStatus.error ? `تعذر تشغيل التلاوة: ${playerStatus.error}` : null);

  return (
    <View style={[styles.safeArea, { backgroundColor: colors.background }]}>
      {/* The navbar and the floating recitation button share one visibility
          state: the first tap anywhere on the page brings both up. */}
      {/* The status-bar band is painted by its own strip that just fades in, so
          the animated part below it is only the bar itself (not the tall
          status + bar block). */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          // Overlaps the bar by 2px and sits above it, so a fractional status
          // bar height can never leave a gap showing the page behind. No
          // elevation or shadow on either piece: a shadow was the other source
          // of a line at the join.
          height: Math.ceil(insets.top) + 2,
          zIndex: 101,
          backgroundColor: colors.surface,
          opacity: navGrow.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0, 1, 1] }),
        }}
      />
      <Animated.View
        ref={navAnchor}
        pointerEvents={navVisible ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          top: Math.ceil(insets.top) - NAV_EXT,
          zIndex: 100,
          overflow: 'hidden',
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderBottomWidth: 1,
          ...navShapeStyle(navGrow, windowWidth, navFullHeight + NAV_EXT),
        }}
      >
      <Animated.View
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          setNavbarHeight(height + insets.top);
          if (height > 0) setNavFullHeight(height);
        }}
        style={[
          styles.overlayNavbar,
          {
            // The bar pads past the safe area, so it paints the status bar
            // region too: the system status bar then reads as the same colour
            // and shade as the navbar.
            top: NAV_EXT,
            left: navInnerLeft(navGrow, windowWidth) as unknown as number,
            right: undefined,
            width: windowWidth,
            paddingTop: 10,
            borderBottomWidth: 0,
            shadowOpacity: 0,
            elevation: 0,
          },
        ]}
      >
        <StaggerIn anim={navAnimation} from={0.62} to={0.84}>
        <Link href="/" replace asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="العودة للسور"
            style={({ pressed }) =>
              StyleSheet.flatten([
                styles.navActionBtn,
                { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                pressed && { opacity: 0.75 },
              ])
            }
          >
            <Ionicons name="chevron-forward" size={15} color={colors.primary} />
            <Text style={[styles.navActionText, { color: colors.primary }]}>السور</Text>
          </Pressable>
        </Link>
        </StaggerIn>

        <StaggerIn anim={navAnimation} from={0.7} to={0.92} style={styles.navCenterSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="الانتقال إلى موضع آخر"
          onPress={() => setNavigationOpen(true)}
          style={({ pressed }) => [
            styles.navCenterInfo,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            pressed && { opacity: 0.75 },
          ]}
        >
          <View style={styles.navTitleRow}>
            <Ionicons name="navigate-outline" size={14} color={colors.primary} />
            <Text style={[styles.navSurahTitle, { color: colors.text }]} numberOfLines={1}>
              سورة {currentSurahName}
            </Text>
            <Ionicons name="chevron-down" size={13} color={colors.textSecondary} />
          </View>
          <Text style={[styles.navPageSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
            صفحة {toArabicDigits(activePageNumber ?? 1)} · الجزء {toArabicDigits(page?.juzNumber ?? 1)}
          </Text>
        </Pressable>
        </StaggerIn>

        <StaggerIn anim={navAnimation} from={0.78} to={1}>
        <View style={styles.navLeftActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="الاختلافات مع شعبة"
            ref={shubaAnchor}
            accessibilityState={{ selected: showShubaDiff }}
            onPress={toggleShubaDiff}
            style={({ pressed }) => [
              styles.navIconBtn,
              showShubaDiff
                ? { backgroundColor: SHUBA_DIFF_WASH, borderColor: SHUBA_DIFF_BLUE, borderWidth: 1.5 }
                : { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
              pressed && { opacity: 0.75 },
            ]}
          >
            <ShubaDiffIcon
              size={18}
              color={showShubaDiff ? SHUBA_DIFF_BLUE : colors.text}
              accent={showShubaDiff ? SHUBA_DIFF_GOLD_ON : colors.accent}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="دليل أحكام التجويد"
            ref={tajweedAnchor}
            onPress={() => {
              setTajweedExampleSeed(Math.random());
              setTajweedGuideOpen(true);
            }}
            style={({ pressed }) => [
              styles.navIconBtn,
              { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Ionicons name="color-palette-outline" size={18} color={colors.text} />
          </Pressable>

          <Link href="/settings" asChild>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="الإعدادات"
              style={({ pressed }) =>
                StyleSheet.flatten([
                  styles.navIconBtn,
                  { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1.5 },
                  pressed && { opacity: 0.75 },
                ])
              }
            >
              <Ionicons name="settings-outline" size={20} color={colors.primary} />
            </Pressable>
          </Link>
        </View>
        </StaggerIn>
      </Animated.View>
      </Animated.View>

      {pageLoading && !noInitialPage ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.message, { color: colors.textSecondary }]}>
            جارٍ تجهيز صفحة المصحف…
          </Text>
        </View>
      ) : noInitialPage ? (
        <View style={[styles.unavailable, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.unavailableTitle, { color: colors.text }]}>تعذر فتح صفحة المصحف</Text>
          <Text style={[styles.message, { color: colors.textSecondary }]}>
            {formatContentError(initialError ?? pageError)}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (initialError) {
                void startLocationQuery.refetch();
              } else {
                void pageQuery.refetch();
              }
            }}
            style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={[styles.retryText, { color: colors.background }]}>إعادة المحاولة</Text>
          </Pressable>
        </View>
      ) : page && pageQuery.data ? (
        <View style={styles.pageStage}>
        <SwipePageViewer
          currentPage={pageQuery.data}
          prevPage={prevPageQuery.data ?? null}
          nextPage={nextPageQuery.data ?? null}
          prev2Page={prev2PageQuery.data ?? null}
          next2Page={next2PageQuery.data ?? null}
          prev3Page={prev3PageQuery.data ?? null}
          next3Page={next3PageQuery.data ?? null}
          fontSize={MUSHAF_FONT_SIZE}
          scrollPage={isLandscape}
          markerScale={displayPreferencesQuery.data?.markerScale ?? 1.1}
          showTajweed={showTajweed}
          showShubaDiff={showShubaDiff}
          cardWordAudio={cardWordAudio.state}
          onCardWordAudioPress={cardWordAudio.play}
          onCardWordAudioStop={cardWordAudio.stop}
          isDark={isNightTheme}
          highlights={highlights}
          hiddenAyahIds={tasmi3HiddenAyahIds}
          tasmi3Active={tasmi3Session !== null}
          selectedElementIds={selectedElementIds}
          topicBands={topicBands}
          activeAyahId={activeAyahId}
          activeWordId={activeWordId}
          recitationFocus={isReciting}
          tasmi3Reveal={tasmi3Reveal}
          onWordPress={onWordPress}
          onAyahPress={onAyahPress}
          onBackgroundPress={handleBackgroundPress}
          onPageTurn={handlePageTurn}
          onInteractionError={setInteractionError}
          onCurrentPageRefit={handleCurrentPageRefit}
          listenForRelayout
          loadingColor={colors.primary}
        />
        {/* The page itself lives in a WebView, so the tour gets a transparent
            layer over the same frame to point at for the long-press step. */}
        <View ref={selectZoneAnchor} style={StyleSheet.absoluteFill} pointerEvents="none" />
        </View>
      ) : null}

      {/* Turns the thematic-section colours back off. It floats over the page —
          it is not tied to the navbar, which hides on a tap — so the reader can
          always clear the bands and get back to a plain page. */}
      {!recitationQueue && !tasmi3Session && (
        <PopPill
          // The eye (and the expanded pill) show and hide together with the navbar.
          visible={navVisible}
          expanded={topicOverlayOn}
          bottom={insets.bottom + 24}
          label="إخفاء ألوان التفصيل"
          colors={colors}
          onPress={() => setTopicOverlayOn((on) => !on)}
        />
      )}

      {/* The شعبة difference marks have no floating pill at the bottom any more:
          محمد asked for it to be gone from the screen. The marks themselves, and
          the button in the navbar that turns them on and off, stay. To bring the
          pill back, render this again:
          {showShubaDiff && !recitationQueue && !tasmi3Session && (
            <PopPill visible={navVisible} expanded bottom={insets.bottom + 82}
              label="الاختلافات مع شعبة · إخفاء" colors={colors} onPress={toggleShubaDiff} />
          )} */}

      {!recitationQueue && !tasmi3Session && (
        <Animated.View
          pointerEvents={navVisible ? 'box-none' : 'none'}
          {...recitationFabResponder.panHandlers}
          style={[
            styles.recitationFabStack,
            {
              bottom: insets.bottom + 24,
              transform: recitationFabPan.getTranslateTransform(),
            },
          ]}>
          <PopFab
            tourId="reader-mic"
            visible={navVisible}
            delay={300}
            label="بدء التسميع"
            icon="mic"
            colors={colors}
            onPress={() => {
              // He has already chosen his ayahs on the page: memorisation
              // listens to exactly those, with nothing left to pick.
              const scope = tasmi3Scope();
              if (scope) {
                startTasmi3(scope);
              }
            }}
          />
          <PopFab
            tourId="reader-play"
            visible={navVisible}
            delay={0}
            label="فتح مشغل التلاوة"
            icon="play"
            colors={colors}
            onPress={() => {
              setScopeIntent('play');
              setScopeDialogOpen(true);
            }}
          />
        </Animated.View>
      )}

      {recitationQueue && (
        <RecitationPlayer
          label={recitationQueue.label}
          offsetBottom={insets.bottom + RECITATION_PLAYER_BOTTOM_GAP}
          colors={colors}
          status={{
            playing: recitationStatus.playing,
            isBuffering: recitationStatus.isBuffering,
            currentIndex: recitationStatus.currentIndex,
            trackCount: recitationStatus.trackCount,
            currentTime: recitationStatus.currentTime,
            duration: recitationStatus.duration,
          }}
          tracks={recitationQueue.tracks}
          ayahRepeatCount={ayahRepeatCount}
          repeatMode={repeatMode}
          onCycleRepeat={() =>
            setRepeatMode((mode) => (mode === 'none' ? 'all' : 'none'))
          }
          onSelectAyahRepeat={selectAyahRepeatCount}
          playbackRate={playbackRate}
          onCycleRate={() => setPlaybackRate((rate) => nextPlaybackRate(rate))}
          sleepTimerMinutes={sleepTimerMinutes}
          onCycleSleepTimer={() => setSleepTimerMinutes((minutes) => nextSleepTimer(minutes))}
          onTogglePlay={toggleRecitationPlay}
          onSeek={(seconds) => void recitationPlaylist.seekTo(seconds)}
          onNext={() => skipRecitationAyah(1)}
          onPrevious={() => skipRecitationAyah(-1)}
          onClose={closeRecitation}
          onOpenPicker={() => {
            setScopeIntent('play');
            setScopeDialogOpen(true);
          }}
          onOpenReciterPicker={() => setReciterPickerOpen(true)}
          reciters={reciters}
          reciterId={reciterId}
          onSelectReciter={selectReciter}
          load={recitationLoad}
          hidden={playerHidden}
        />
      )}

      {displayPreferencesError && (
        <Text accessibilityRole="alert" style={styles.error}>{displayPreferencesError}</Text>
      )}
      {highlightError && <Text accessibilityRole="alert" style={styles.error}>{highlightError}</Text>}
      {visibleAudioError && (
        <Text accessibilityRole="alert" style={styles.error}>{visibleAudioError}</Text>
      )}
      {interactionError && (
        <Text
          accessibilityRole="alert"
          style={[styles.error, recitationQueue ? styles.errorAbovePlayer : null]}>
          {interactionError}
        </Text>
      )}
      {navigationError && !navigationOpen && (
        <Text accessibilityRole="alert" style={styles.error}>{navigationError}</Text>
      )}
      {!isPlayingAudio &&
        selectionOnPage &&
        selectionAnchorPage !== null &&
        selectionAnchorPage === page?.pageNumber && (
        <SelectionToolbar
          surahName={currentSurahName}
          anchorRect={selectionAnchor}
          navbarHeight={navbarHeight}
          buttonSize={displayPreferencesQuery.data?.toolbarSize ?? 40}
          buttonShape={displayPreferencesQuery.data?.toolbarShape ?? DEFAULT_READER_TOOLBAR_SHAPE}
          isBookmarked={isBookmarked}
          isWordSaved={isWordSaved}
          isDailyReadingReady={khatmaQuery.data !== undefined}
          isDailyReadingComplete={isDailyReadingComplete}
          khatmaKind={activeKhatma?.kind ?? 'reading'}
          isAudioPlaying={isPlayingAudio}
          onHighlightsChanged={() => setHighlightRevision((revision) => revision + 1)}
          onToggleBookmark={toggleBookmark}
          onToggleSaveWord={toggleSaveWord}
          onToggleDailyReading={markKhatmaHere}
          onPlayAudio={playSelection}
          onStopAudio={stopAudio}
          onOpenPlayMenu={openPlayMenu}
          onOpenAyah={openAyah}
          pageAyahs={tafsirPageAyahs}
        />
      )}
      <KhatmaPickSheet
        visible={khatmaPick !== null}
        items={(khatmaQuery.data?.items ?? []).filter((item) => khatmaPick?.ids.includes(item.id))}
        today={toDateKey(new Date())}
        page={khatmaPick?.page ?? null}
        onCancel={() => setKhatmaPick(null)}
        onPick={(id) => {
          const pick = khatmaPick;
          setKhatmaPick(null);
          if (pick) {
            void markKhatmaAt(id, pick.page, pick.stoppedAt).then((message) => {
              if (message) {
                Alert.alert('الختمة', message);
              }
            });
          }
        }}
      />
      {khatmaEvent && (
        <KhatmaReachedToast
          key={khatmaEvent.id}
          event={khatmaEvent}
          onDone={() => {
            setKhatmaEvent(null);
            setKhatmaUndo(null);
          }}
          onUndo={() => {
            const target = khatmaUndo;
            setKhatmaUndo(null);
            setKhatmaEvent(null);
            if (target) {
              void undoKhatmaMarkSaved(database, target.khatmaId).then((list) => {
                queryClient.setQueryData(['khatmas'], list);
              });
            }
          }}
        />
      )}

      <NavigationDialog
        visible={navigationOpen}
        mode={navigationMode}
        value={navigationValue}
        busy={navigationBusy}
        error={navigationError}
        directory={directory}
        currentSurahNumber={selection?.surahNumber ?? page?.surahs[0]?.surahNumber ?? null}
        colors={colors}
        onModeChange={(mode) => {
          setNavigationMode(mode);
          setNavigationValue('');
          setNavigationError(null);
        }}
        onValueChange={setNavigationValue}
        onClose={() => {
          setNavigationOpen(false);
          setNavigationError(null);
        }}
        onSubmit={() => void navigateTo(navigationMode, navigationValue)}
        onChoose={(mode, value) => void navigateTo(mode, String(value))}
        onDirectoryRetry={() => void directoryQuery.refetch()}
      />

      <ReaderTourBridge
        showNavbar={showNavbar}
        showShubaDiff={showShubaDiff}
        toggleShubaDiff={toggleShubaDiff}
        showTajweed={showTajweed}
        toggleTajweed={toggleTajweed}
      />
      <TajweedGuideDialog
        visible={tajweedGuideOpen}
        page={page}
        colors={colors}
        showTajweed={showTajweed}
        canToggleTajweed={Boolean(displayPreferencesQuery.data)}
        exampleSeed={tajweedExampleSeed}
        onToggleTajweed={toggleTajweed}
        onRandomize={() => setTajweedExampleSeed(Math.random())}
        onClose={() => setTajweedGuideOpen(false)}
      />

      <SurahTopicsSheet
        visible={topicsOpen}
        surahNumber={selection?.surahNumber ?? page?.surahs[0]?.surahNumber ?? null}
        surahName={currentSurahName}
        onSelectSection={openTopicSection}
        onClose={() => setTopicsOpen(false)}
      />

      {scopeDialogOpen && (
        <RecitationScopeDialog
          key={`${reciterId}-${scopeIntent}`}
          intent={scopeIntent}
          visible
          colors={colors}
          reciters={reciters}
          reciterId={reciterId}
          surahs={directory?.surahs}
          currentSurahNumber={selection?.surahNumber ?? page?.surahs[0]?.surahNumber ?? 1}
          currentJuzNumber={page?.juzNumber ?? 1}
          currentPageNumber={activePageNumber ?? 1}
          currentAyahNumber={currentAyahNumber}
          busy={recitationBusy}
          error={recitationError}
          onSelectReciter={selectReciter}
          onConfirm={(scope) => void startRecitation(scope)}
          onTasmi3={startTasmi3}
          chapterOnly={
            scopeIntent === 'play' && isFullSurahReciter(reciterId) && !hasAyahTimings(reciterId)
          }
          unavailableSurahs={isHaramReciter(reciterId) ? HARAM_UNCOVERED_SURAHS : undefined}
          availabilityNote={
            isHaramReciter(reciterId)
              ? `تسجيلات الحرم تغطي ${toArabicDigits(HARAM_COVERED_SURAHS.length)} سورة من ${toArabicDigits(114)}؛ السور الباهتة غير متاحة.`
              : undefined
          }
          ayahSeek={hasAyahTimings(reciterId)}
          rewayah={rewayah}
          onSelectRewayah={selectRewayah}
          onClose={() => {
            setScopeDialogOpen(false);
            setRecitationError(null);
          }}
        />
      )}

      {playMenuOpen && (
        <RecitationPlayMenu
          visible
          colors={colors}
          surahName={playMenuSurahName}
          ayahNumber={playMenuAyahNumber}
          busy={recitationBusy}
          error={recitationError}
          onChoose={handlePlayScope}
          onClose={() => {
            setPlayMenuOpen(false);
            setRecitationError(null);
          }}
        />
      )}

      {reciterPickerOpen && (
        <ReciterPickerDialog
          visible
          colors={colors}
          reciters={reciters}
          reciterId={reciterId}
          rewayah={rewayah}
          onSelectRewayah={selectRewayah}
          onSelect={selectReciter}
          onClose={() => setReciterPickerOpen(false)}
        />
      )}
      {tasmi3Session && (
        <Tasmi3Panel
          visible
          scope={tasmi3Session}
          ayahWords={quranLabAyahWords}
          ayahWordCounts={quranLabAyahWordCounts}
          onProgress={setTasmi3Word}
          wordStatus={tasmi3WordStatus}
          reachedWord={tasmi3Word}
          onAyahFeedback={(ayahNumber, reviews) => {
            setTasmi3Feedback((current) => ({ ...current, [ayahNumber]: reviews }));
          }}
          onHide={() => {
            setTasmi3Started(true);
            setTasmi3Revealed(false);
            setTasmi3Word(null);
            setTasmi3Feedback({});
          }}
          onReveal={() => {
            setTasmi3Started(false);
            setTasmi3Revealed(true);
          }}
          onExit={() => {
            setTasmi3Session(null);
            setTasmi3Started(false);
            setTasmi3Revealed(false);
            setTasmi3Word(null);
            setTasmi3Feedback({});
          }}
        />
      )}
      {/* The page keeps its place underneath: this only covers the moment it
          takes to lay it out again after the phone was turned. */}
      <RotationVeil isDark={isNightTheme} accent={colors.primary} textColor={colors.text} />
    </View>
  );
}

/** Navbar open: a circle drops in (first part), then fills out to the full bar. */
const NAV_OPEN_MS = 650;
// Navbar entrance options (the animation sits on the bar below the status band):
// 1 = drops from the top and bounces once, 2 = fades and scales out of the top
// edge, 3 = wipes in from the right (the RTL start side).
// The bar carries NAV_EXT extra px above its content, hidden under the status
// band, so the drop's overshoot never opens a gap that shows the page.
const NAV_EXT = 40;

/** The blue the Shuba difference marks use, and the wash behind its nav button. */
const SHUBA_DIFF_BLUE = '#29629E';
const SHUBA_DIFF_WASH = '#E6EEF8';
/** The gold reads on the pale wash the button turns on, where the theme's gold does not. */
const SHUBA_DIFF_GOLD_ON = '#8C5E12';
const NAV_VARIANT: 1 | 2 | 3 = 1;
const NAV_EASING = {
  1: Easing.bezier(0.22, 0.61, 0.36, 1),
  2: Easing.out(Easing.cubic),
  3: Easing.inOut(Easing.cubic),
} as const;

function navShapeStyle(grow: Animated.Value, windowWidth: number, fullHeight: number) {
  const lerp = (out: number[]) => grow.interpolate({ inputRange: [0, 1], outputRange: out });
  if (NAV_VARIANT === 1) {
    return {
      left: 0,
      width: windowWidth,
      height: fullHeight,
      // Gentle: a short slide out from under the status band, fully opaque with its
      // items the whole time, no overshoot.
      // Fully opaque from the first frame (only fully hidden at rest).
      opacity: grow.interpolate({ inputRange: [0, 0.03, 1], outputRange: [0, 1, 1] }),
      transform: [{ translateY: lerp([-44, 0]) }],
    };
  }
  if (NAV_VARIANT === 2) {
    return {
      left: 0,
      width: windowWidth,
      height: fullHeight,
      opacity: grow.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: lerp([-(fullHeight / 2), 0]) },
        { scaleY: lerp([0.4, 1]) },
        { scaleX: lerp([0.86, 1]) },
      ],
    };
  }
  return {
    left: lerp([windowWidth, 0]),
    width: lerp([0, windowWidth]),
    height: fullHeight,
    opacity: grow.interpolate({ inputRange: [0, 0.05, 1], outputRange: [0, 1, 1] }),
  };
}

function navInnerLeft(grow: Animated.Value, windowWidth: number) {
  return NAV_VARIANT === 3 ? grow.interpolate({ inputRange: [0, 1], outputRange: [-windowWidth, 0] }) : 0;
}

/** Fades and lifts a navbar child in, between two points of the navbar animation. */
function StaggerIn({
  anim,
  from,
  to,
  style,
  children,
}: {
  anim: Animated.Value;
  from: number;
  to: number;
  style?: ComponentProps<typeof Animated.View>['style'];
  children: ReactNode;
}) {
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: anim.interpolate({ inputRange: [0, from, to, 1], outputRange: [0, 0, 1, 1] }),
          transform: [
            {
              translateY: anim.interpolate({ inputRange: [0, from, to, 1], outputRange: [6, 6, 0, 0] }),
            },
          ],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** The "hide topic colours" pill: grows from a small circle to the full pill. */
function PopPill({
  visible,
  expanded,
  bottom,
  label,
  colors,
  onPress,
}: {
  visible: boolean;
  /** True while the colours are on: the button is the full pill. Otherwise a small circle. */
  expanded: boolean;
  bottom: number;
  label: string;
  colors: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  const [vis] = useState(() => new Animated.Value(0));
  const [grow] = useState(() => new Animated.Value(0));
  const [fullWidth, setFullWidth] = useState(170);
  const expandedRef = useRef(expanded);
  // Synced in an effect (declared before the visibility effect below, so it
  // runs first): the ref is read from that effect, never during render.
  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);
  // The bar shows and hides with the rest of the reader chrome. On show, the
  // circle appears first and then opens into the pill if the colours are on.
  useEffect(() => {
    if (visible) {
      grow.setValue(0);
      Animated.timing(vis, { toValue: 1, duration: 200, useNativeDriver: false }).start();
      if (expandedRef.current) {
        Animated.timing(grow, { toValue: 1, duration: 420, delay: 150, useNativeDriver: false }).start();
      }
    } else {
      Animated.timing(vis, { toValue: 0, duration: 180, useNativeDriver: false }).start();
    }
  }, [vis, grow, visible]);
  // Tapping the button grows the pill out of the circle, or folds it back in.
  useEffect(() => {
    Animated.timing(grow, {
      toValue: expanded ? 1 : 0,
      duration: expanded ? 420 : 320,
      useNativeDriver: false,
    }).start();
  }, [grow, expanded]);
  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        styles.topicDismiss,
        {
          bottom,
          height: 38,
          paddingHorizontal: 0,
          paddingVertical: 0,
          overflow: 'hidden',
          backgroundColor: colors.surface,
          borderColor: colors.primary,
          opacity: vis,
          width: grow.interpolate({ inputRange: [0, 1], outputRange: [38, fullWidth] }),
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'إخفاء ألوان التفصيل الموضوعي' : 'إظهار ألوان التفصيل الموضوعي'}
        onPress={onPress}
        style={styles.topicDismissInner}
        onLayout={(event) => {
          const width = Math.ceil(event.nativeEvent.layout.width);
          if (width > 38 && width !== fullWidth) setFullWidth(width);
        }}>
        <Ionicons name={expanded ? 'close-circle' : 'eye'} size={18} color={colors.primary} />
        <Animated.Text
          numberOfLines={1}
          style={[
            styles.topicDismissText,
            {
              color: colors.primary,
              opacity: grow.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 0, 1] }),
            },
          ]}>
          {label}
        </Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

/** Round floating button that slides in from the left edge, then (play) pulses a ring once. */
function PopFab({
  tourId,
  icon,
  label,
  delay,
  visible,
  colors,
  onPress,
}: {
  /** The intro tour points at this one button, not at the pair. */
  tourId: 'reader-mic' | 'reader-play';
  icon: 'mic' | 'play';
  label: string;
  delay: number;
  visible: boolean;
  colors: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  const tourAnchor = useTourAnchor(tourId);
  const [anim] = useState(() => new Animated.Value(0));
  const [ring] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (visible) {
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, {
          toValue: 1,
          duration: 380,
          easing: Easing.bezier(0.2, 0.8, 0.2, 1),
          useNativeDriver: true,
        }),
      ]).start(() => {
        // One faint ring pulses around the play button once it has arrived.
        if (icon === 'play') {
          ring.setValue(0);
          Animated.timing(ring, { toValue: 1, duration: 650, useNativeDriver: true }).start();
        }
      });
    } else {
      // Slides back out to the left and fades.
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
    }
  }, [anim, delay, icon, ring, visible]);
  return (
    <Animated.View
      ref={tourAnchor}
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        styles.recitationFab,
        {
          backgroundColor: colors.primary,
          borderColor: colors.surface,
          opacity: anim.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [
            { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }) },
          ],
        },
      ]}>
      {icon === 'play' && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -2,
            left: -2,
            width: 52,
            height: 52,
            borderRadius: 26,
            borderWidth: 2,
            borderColor: colors.primary,
            opacity: ring.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.7, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
          }}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.recitationFabButton, pressed && styles.recitationFabPressed]}>
        <Ionicons name={icon} size={22} color={colors.background} />
      </Pressable>
    </Animated.View>
  );
}

function NavigationDialog({
  visible,
  mode,
  value,
  busy,
  error,
  directory,
  currentSurahNumber,
  colors,
  onModeChange,
  onValueChange,
  onClose,
  onSubmit,
  onChoose,
  onDirectoryRetry,
}: {
  visible: boolean;
  mode: NavigationMode;
  value: string;
  busy: boolean;
  error: string | null;
  directory: QuranSurahDirectory | undefined;
  currentSurahNumber: number | null;
  colors: ReturnType<typeof useTheme>;
  onModeChange: (mode: NavigationMode) => void;
  onValueChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  onChoose: (mode: NavigationMode, value: number) => void;
  onDirectoryRetry: () => void;
}) {
  const sheet = GOTO_SHEETS[useThemeName()];
  const modes: { key: NavigationMode; label: string }[] = [
    { key: 'page', label: 'صفحة' },
    { key: 'surah', label: 'سورة' },
    { key: 'juz', label: 'جزء' },
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.navigationOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق التنقل"
          style={styles.navigationBackdrop}
          onPress={onClose}
        />
        <View style={[styles.navigationDialog, { backgroundColor: sheet.panel, borderColor: sheet.gold }]}>
          <View style={styles.navigationHeader}>
            <View style={styles.navigationTitleRow}>
              <View style={styles.navigationTitleGroup}>
                <View style={[styles.navigationTitleIcon, { backgroundColor: `${sheet.gold}26` }]}>
                  <Ionicons name="navigate-outline" size={15} color={sheet.gold} />
                </View>
                <Text style={[styles.navigationTitle, { color: sheet.cream }]}>انتقال إلى</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="إغلاق التنقل"
                onPress={onClose}
                style={[styles.navigationClose, { backgroundColor: sheet.panelLight }]}>
                <Ionicons name="close" size={17} color={sheet.cream} />
              </Pressable>
            </View>
            <View style={styles.navigationOrnament}>
              <View style={[styles.ornamentLine, { backgroundColor: sheet.gold }]} />
              <View style={[styles.ornamentDiamond, { backgroundColor: sheet.gold }]} />
              <View style={[styles.ornamentLine, { backgroundColor: sheet.gold }]} />
            </View>
          </View>
          <View style={styles.navigationModes}>
            {modes.map((option) => (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === option.key }}
                onPress={() => onModeChange(option.key)}
                style={[
                  styles.navigationMode,
                  {
                    backgroundColor: mode === option.key ? sheet.gold : 'transparent',
                    borderColor: sheet.gold,
                  },
                ]}>
                <Text style={[styles.navigationModeLabel, { color: mode === option.key ? sheet.onGold : sheet.cream }]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {mode === 'page' ? (
            <View style={styles.pageInputRow}>
              <TextInput
                accessibilityLabel="رقم الصفحة من ١ إلى ٦٠٤"
                keyboardType="number-pad"
                value={value}
                onChangeText={onValueChange}
                placeholder="رقم الصفحة (١–٦٠٤)"
                placeholderTextColor={`${sheet.cream}80`}
                style={[styles.pageInput, { color: sheet.cream, borderColor: sheet.gold, backgroundColor: sheet.panelLight }]}
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={onSubmit}
                style={[styles.goButton, { backgroundColor: sheet.gold }]}>
                <Text style={[styles.goButtonText, { color: sheet.onGold }]}>
                  {busy ? '…' : 'اذهب'}
                </Text>
              </Pressable>
            </View>
          ) : mode === 'juz' ? (
            <ScrollView contentContainerStyle={styles.destinationGrid}>
              {Array.from({ length: 30 }, (_, index) => index + 1).map((juz) => (
                <Pressable
                  key={juz}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => onChoose('juz', juz)}
                  style={[styles.destinationItem, { backgroundColor: sheet.panelLight, borderColor: sheet.gold }]}>
                  <Text style={[styles.destinationLabel, { color: sheet.name }]}>الجزء {toArabicNumbers(juz)}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : directory ? (
            <FlatList
              data={directory.surahs}
              keyExtractor={(surah) => String(surah.surahNumber)}
              contentContainerStyle={styles.surahList}
              // Only the rows near the screen are built, and the list opens on
              // the surah being read, so the sheet appears at once.
              initialNumToRender={12}
              windowSize={7}
              getItemLayout={(_, index) => ({
                length: SURAH_ROW_HEIGHT,
                offset: SURAH_ROW_HEIGHT * index,
                index,
              })}
              initialScrollIndex={
                currentSurahNumber !== null
                  ? Math.max(0, Math.min(directory.surahs.length - 1, currentSurahNumber - 1) - 1)
                  : 0
              }
              renderItem={({ item: surah }) => {
                const isCurrent = surah.surahNumber === currentSurahNumber;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: isCurrent }}
                    disabled={busy}
                    onPress={() => onChoose('surah', surah.surahNumber)}
                    style={({ pressed }) => [
                      styles.surahItem,
                      {
                        borderColor: sheet.gold,
                        backgroundColor: isCurrent ? `${sheet.gold}33` : sheet.panelLight,
                        borderWidth: isCurrent ? 2.5 : 1.5,
                      },
                      pressed && styles.surahItemPressed,
                    ]}>
                    <View style={[styles.surahNumberBadge, { backgroundColor: sheet.gold }]}>
                      <Text style={[styles.surahNumber, { color: sheet.onGold }]}>
                        {toArabicNumbers(surah.surahNumber)}
                      </Text>
                    </View>
                    <View style={styles.surahTextBlock}>
                      <Text style={[styles.surahName, { color: sheet.name }]}>{surah.nameArabic}</Text>
                      <Text style={[styles.surahMeta, { color: `${sheet.cream}B3` }]}>
                        {isCurrent ? 'أنت هنا · ' : ''}
                        {surah.revelationPlace === 'makkah' ? 'مكية' : 'مدنية'} · {toArabicNumbers(surah.ayahCount)} {surah.ayahCount >= 3 && surah.ayahCount <= 10 ? 'آيات' : 'آية'}
                      </Text>
                    </View>
                    <Ionicons name="chevron-back" size={15} color={sheet.gold} />
                  </Pressable>
                );
              }}
            />
          ) : (
            <Pressable accessibilityRole="button" onPress={onDirectoryRetry}>
              <Text style={[styles.directoryMessage, { color: sheet.name }]}>
                تعذر تحميل السور. اضغط لإعادة المحاولة.
              </Text>
            </Pressable>
          )}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View>
      </View>
    </Modal>
  );
}

async function saveSetting(
  database: ReturnType<typeof useSQLiteContext>,
  key: string,
  value: string,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    value,
    new Date().toISOString(),
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function retryPageQuery(failureCount: number, error: unknown): boolean {
  return failureCount < PAGE_QUERY_RETRY_COUNT &&
    error instanceof ContentUnavailableError &&
    (error.reason === 'network' || error.reason === 'server');
}

function pageQueryRetryDelay(attemptIndex: number): number {
  return Math.min(300 * 2 ** attemptIndex, 1_200);
}

/** Height of a surah row plus the gap under it; the list is laid out from it without measuring. */
const SURAH_ROW_HEIGHT = 66;

const SLEEP_TIMER_STEPS = [15, 30, 60];

function nextSleepTimer(current: number | null): number | null {
  if (current === null) {
    return SLEEP_TIMER_STEPS[0];
  }
  const index = SLEEP_TIMER_STEPS.indexOf(current);
  return index < 0 || index === SLEEP_TIMER_STEPS.length - 1 ? null : SLEEP_TIMER_STEPS[index + 1];
}

function parseArabicNumber(value: string): number {
  const normalized = value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  return Number(normalized.trim());
}

function formatContentError(error: unknown): string {
  if (error instanceof ContentUnavailableError) {
    if (error.reason === 'invalid-data') {
      return 'تعذر التحقق من بيانات الصفحة القادمة من المصدر.';
    }
    if (error.reason === 'network') {
      return 'تعذر الاتصال بـ Quran.com. تحقق من الإنترنت وحاول مجددًا.';
    }
    return 'خدمة Quran.com غير متاحة مؤقتًا. حاول مرة أخرى لاحقًا.';
  }
  return friendlyError(error, 'تعذر فتح صفحة المصحف.');
}

function toArabicNumbers(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

/** Page number of an ayah among the pages already loaded, or null if absent. */
function findAyahPage(
  pages: (MushafPage | undefined)[],
  surahNumber: number,
  ayahNumber: number,
): number | null {
  for (const entry of pages) {
    if (
      entry?.ayahs.some(
        (ayah) => ayah.surahNumber === surahNumber && ayah.ayahNumber === ayahNumber,
      )
    ) {
      return entry.pageNumber;
    }
  }
  return null;
}

const styles = StyleSheet.create({
  pageStage: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  overlayNavbar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  navActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  navActionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  navCenterSlot: {
    flex: 1,
    alignItems: 'center',
  },
  navCenterInfo: {
    flex: 1,
    // Held sideways the bar has room to spare; without a cap the box stretches
    // into a wide empty pill across the middle of the screen.
    maxWidth: 320,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  navTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
  },
  navSurahTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    textAlign: 'center',
    flexShrink: 1,
  },
  navPageSubtitle: {
    fontSize: 11,
    marginTop: 1,
    textAlign: 'center',
  },
  navLeftActions: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  navIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** The thematic-detail entry point: a filled chip so it stands out in the bar. */
  navTopicsBtn: {
    shadowColor: '#0E7A57',
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  recitationFabStack: {
    position: 'absolute',
    left: 18,
    width: 52,
    gap: 14,
    zIndex: 30,
  },
  recitationFab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
    zIndex: 30,
  },
  recitationFabButton: {
    width: '100%',
    height: '100%',
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recitationFabPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.95 }],
  },
  /** Floating chip that clears the thematic-section colours from the page. */
  topicDismiss: {
    position: 'absolute',
    right: 18,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 22,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
    zIndex: 31,
  },
  topicDismissInner: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingRight: 9,
    paddingLeft: 12,
  },
  topicDismissText: {
    fontSize: 13,
    fontWeight: '600',
  },
  navIconGlyph: {
    fontSize: 16,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  message: {
    fontSize: 15,
    lineHeight: 25,
    textAlign: 'center',
  },
  unavailable: {
    margin: Spacing.four,
    padding: Spacing.four,
    borderWidth: 1,
    borderRadius: 20,
    gap: Spacing.three,
  },
  unavailableTitle: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'right',
  },
  retryButton: {
    padding: Spacing.three,
    borderRadius: 13,
    alignSelf: 'flex-start',
  },
  retryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  error: {
    color: '#B42318',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    textAlign: 'right',
  },
  /**
   * The floating player is pinned over the bottom of the screen, so a message
   * about the recitation has to clear it: an error hidden behind the player is
   * the same as no error at all.
   */
  errorAbovePlayer: {
    marginBottom: 200,
    zIndex: 96,
  },
  navigationOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.three,
  },
  navigationBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
  },
  navigationDialog: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '82%',
    borderWidth: 1,
    borderRadius: 24,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  navigationHeader: {
    gap: 10,
  },
  navigationTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navigationTitleGroup: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  navigationTitleIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navigationClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navigationOrnament: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ornamentLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  ornamentDiamond: {
    width: 7,
    height: 7,
    borderRadius: 1,
    transform: [{ rotate: '45deg' }],
  },
  navigationTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  navigationModes: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
  },
  navigationMode: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
  },
  navigationModeLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  pageInputRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pageInput: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    textAlign: 'right',
  },
  goButton: {
    minWidth: 68,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  goButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  destinationGrid: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  destinationItem: {
    width: '31%',
    paddingVertical: Spacing.two,
    borderWidth: 1.5,
    borderRadius: 10,
    alignItems: 'center',
  },
  destinationLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  surahList: {
    paddingBottom: Spacing.three,
  },
  surahItem: {
    height: SURAH_ROW_HEIGHT - 8,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    marginBottom: 8,
    borderWidth: 1.5,
    borderRadius: 12,
  },
  surahTextBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  surahMeta: {
    fontSize: 11,
  },
  surahItemPressed: {
    opacity: 0.6,
  },
  surahNumberBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  surahNumber: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  surahName: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  directoryMessage: {
    paddingVertical: Spacing.three,
    fontSize: 14,
    textAlign: 'center',
  },
});

const GOTO_SHEETS = {
  dark: {
    panel: '#0F3B2E',
    panelLight: '#16503E',
    gold: '#D4AF5A',
    cream: '#F4EBD3',
    name: '#D4AF5A',
    onGold: '#0F3B2E',
  },
  light: {
    panel: '#FFFFFF',
    panelLight: '#F7F6F2',
    gold: '#B8923A',
    cream: '#17463A',
    name: '#17463A',
    onGold: '#FFFFFF',
  },
};

function toArabicDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

/**
 * The reader's side of the tour, in a component of its own.
 *
 * The steps that talk about the word menu need the menu open on the real word,
 * and the tajweed and شعبة steps need their view switched on before the box is
 * drawn. All of that used to sit in the screen body, where subscribing to the
 * tour re-rendered the whole page view on every step and made the box crawl
 * across the screen. It renders nothing and only acts.
 */
function ReaderTourBridge({
  showNavbar,
  showShubaDiff,
  toggleShubaDiff,
  showTajweed,
  toggleTajweed,
}: {
  showNavbar: () => void;
  showShubaDiff: boolean;
  toggleShubaDiff: () => void;
  showTajweed: boolean;
  toggleTajweed: () => void;
}) {
  const tourStepId = useTourStepId();
  const wantsMenu =
    tourStepId === 'reader-select-zone' || (tourStepId?.startsWith('sel-') ?? false);
  const wantsShuba = tourStepId?.startsWith('shuba-') ?? false;

  // The controls the tour points at live in the chrome, so raise it for them.
  useEffect(() => {
    if (!tourStepId) {
      return;
    }
    if (
      tourStepId === 'reader-mic' ||
      tourStepId === 'reader-play' ||
      tourStepId === 'reader-nav' ||
      tourStepId === 'reader-tajweed' ||
      tourStepId === 'reader-shuba' ||
      wantsMenu ||
      wantsShuba
    ) {
      showNavbar();
    }
  }, [showNavbar, tourStepId, wantsMenu, wantsShuba]);

  // Tajweed: the colours have to be on the page before the step points at them.
  useEffect(() => {
    if (tourStepId === 'reader-tajweed' && !showTajweed) {
      toggleTajweed();
    }
  }, [showTajweed, toggleTajweed, tourStepId]);

  // شعبة: the marks have to be on the page before the step points at them.
  useEffect(() => {
    if (wantsShuba && !showShubaDiff) {
      toggleShubaDiff();
    }
  }, [showShubaDiff, toggleShubaDiff, wantsShuba]);

  // The word menu is the one thing the tour cannot open from the host: the page
  // owns the hit testing, so the tour asks it for the press and the ordinary
  // selection path opens the real menu around the real word. It keeps asking
  // until the menu is really there - a single ask that lands while the page is
  // still laying out leaves the step pointing at nothing - and closes it again
  // on the first step that is not about the menu.
  useEffect(() => {
    if (!wantsMenu) {
      useReaderSelectionStore.getState().clearSelection();
      return;
    }
    let cancelled = false;
    let asked = 0;
    const ask = () => {
      if (cancelled || asked >= 24) {
        return;
      }
      if (!useReaderSelectionStore.getState().selection) {
        asked += 1;
        requestPageWordPress();
      }
      setTimeout(ask, 500);
    };
    ask();
    return () => {
      cancelled = true;
    };
  }, [wantsMenu]);

  // The شعبة difference card: open it on a word that really carries a
  // difference, then play its شعبة reading so he hears the difference instead
  // of reading about it.
  useEffect(() => {
    if (tourStepId !== 'shuba-word') {
      return;
    }
    let cancelled = false;
    let asked = 0;
    const ask = () => {
      if (cancelled || asked >= 12) {
        return;
      }
      asked += 1;
      requestShubaWordPress();
      setTimeout(ask, 350);
    };
    ask();
    const play = setTimeout(() => {
      if (!cancelled) {
        requestShubaPlay();
      }
    }, 1400);
    return () => {
      cancelled = true;
      clearTimeout(play);
    };
  }, [tourStepId]);

  return null;
}
