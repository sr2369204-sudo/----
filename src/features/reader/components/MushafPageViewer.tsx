import { createElement, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { SURAH_NAME_ART } from '@/features/reader/assets/surah-name-art';
import { SURAH_HEADER_ART_URI } from '@/features/reader/assets/surah-header-art';
import type { Highlight } from '@/features/annotations/types';
import type { MushafPage } from '@/features/quran/types';
import type { QuranLabWordReview } from '@/features/quranlab/feedback/recitation-review';
import type { CachedMushafPage } from '@/features/reader/services/mushaf-page-cache';
import { shubaDiffWord } from '@/features/reader/data/hafs-shuba-diff';
import type {
  CardWordAudioState,
  CardWordAudioTarget,
} from '@/features/reader/hooks/use-card-word-audio';
import { SHUBA_SUBSET_FONT_SRC } from '@/features/reader/assets/shuba-subset-font-base64';
import { shubaDiffFontRules, shubaSubsetFontFace } from '@/features/reader/services/shuba-diff-font';
import { shubaSubsetFontUri } from '@/features/reader/services/shuba-font-file';
import {
  buildHighlightElements,
  getMushafPageCenteringOffset,
  MUSHAF_FALLBACK_INK_RATIO,
  MUSHAF_FALLBACK_ROW_FONT_RATIO,
  MUSHAF_LINE_AIR_RATIO,
  MUSHAF_LINE_HEIGHT_RATIO,
  MUSHAF_MAX_FONT_ROW_RATIO,
  MUSHAF_MAX_FONT_WIDTH_RATIO,
  MUSHAF_PAGE_CHROME_HEIGHT,
  MUSHAF_SAFE_ROW_FONT_RATIO,
  renderMushafLinesHtml,
  toArabicNumberString,
  type HighlightElementMap,
} from '@/features/reader/services/mushaf-page-markup';

import { perfRecord } from '@/features/reader/services/reader-perf';
import { onPageRelayoutRequest, type RefitOrigin } from '@/features/reader/components/rotationTurn';
import { onPageCommand } from '@/features/onboarding/tour-page-press';
import { friendlyError } from '@/features/errors/friendly-error';
export type PageTurnDirection = 'next' | 'previous';

/** Position of a tapped element inside the WebView viewport (CSS pixels). */
export type ElementRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * A run of ayahs on this page that belongs to one thematic section, painted as
 * a soft coloured band behind its words. Several bands — one per section on the
 * page, each a different colour — let the reader see at a glance where one
 * section ends and the next begins, without reading the section list.
 */
export type TopicBand = {
  /** Stable id of the section the band belongs to. */
  id: string;
  /** Fill of the band; a translucent colour so the words stay legible. */
  color: string;
  /** Document ids of the ayahs in the band, e.g. `ayah-2-10`. */
  ayahIds: string[];
};

export type Tasmi3Reveal = {
  ayahId: string;
  upTo: number;
  wordReviews?: QuranLabWordReview[];
};

type Props = {
  page: MushafPage;
  /**
   * The cached page whose fonts are used. The fonts are loaded from files in
   * the app cache; the base64 copy is only read when file loading is not
   * possible on this phone.
   */
  fonts: Pick<CachedMushafPage, 'fontUri' | 'basmalaFontUri' | 'fontBase64' | 'basmalaFontBase64'>;
  /**
   * Sideways: lay the page out at the full width, which makes the text large,
   * and let the reader scroll down through the page instead of seeing it whole.
   */
  scrollPage?: boolean;
  fontSize: number;
  markerScale?: number;
  showTajweed: boolean;
  /**
   * Marks every word whose letters differ in the Shuba reading with a gold
   * line under it, and answers a tap on one of those words with both readings.
   */
  showShubaDiff?: boolean;
  /**
   * The word whose sound is playing right now, and its reading. Each line of
   * the difference card shows a spinner while its sound opens and a stop
   * square while it is heard.
   */
  cardWordAudio?: CardWordAudioState | null;
  /** A press on the listen button at the end of either line. */
  onCardWordAudioPress?: (target: CardWordAudioTarget) => void;
  /** The card closed, or its button was pressed again, while the word played. */
  onCardWordAudioStop?: () => void;
  isDark: boolean;
  highlights: Highlight[];
  /**
   * Document ids of the currently selected elements. A single word id renders a
   * word outline; one or more `ayah-*` ids draw a box around every ayah in the
   * selection, so a range of ayahs reads as one continuous frame.
   */
  selectedElementIds: string[] | null;
  /**
   * Coloured bands that group the ayahs of this page by thematic section. Drawn
   * as an overlay, so a page can be pre-rendered as a neighbour and still stay
   * byte-identical when the bands change.
   */
  topicBands?: TopicBand[];
  /** Ayah ids whose text is hidden during memorisation recording. */
  hiddenAyahIds?: string[];
  /** Bakes the concealment into the initial document before the WebView paints. */
  tasmi3Active?: boolean;
  /**
   * Document id of the ayah being recited right now, drawn as its own frame so
   * the reader can follow the reciter without opening the word/ayah tools.
   */
  activeAyahId?: string | null;
  /**
   * Document id of the single word being recited right now (`word-<id>`). It is
   * painted as a filled box that glides from word to word inside the reciting
   * ayah's frame, so the reader can follow the recitation word by word.
   */
  activeWordId?: string | null;
  /**
   * True while a recitation is running. The page then draws only the frame that
   * travels with the reciting ayah: the reader's own selection is kept but left
   * unpainted, and taps no longer open the word/ayah tools.
   */
  recitationFocus?: boolean;
  /**
   * Words uncovered up to the heard place, plus calibrated review marks for
   * completed ayahs. Heard progress reveals text; only completed-take feedback
   * marks a word for review.
   */
  tasmi3Reveal?: Tasmi3Reveal[] | null;
  onWordPress: (
    surahNumber: number,
    ayahNumber: number,
    wordId: string,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => void;
  onAyahPress: (
    surahNumber: number,
    ayahNumber: number,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => void;
  onInteractionError: (message: string) => void;
  /**
   * Fired when a tap lands on the page without hitting a word or an ayah. The
   * tools opened from the page are dismissed from here: the page itself reports
   * the tap, so a tap on another ayah is never mistaken for a dismissal.
   */
  onBackgroundPress?: () => void;
  /**
   * Fired once the page has fully laid out: fonts decoded, line fitting applied
   * and the first paint committed. The parent must not reveal a page before this.
   */
  onReady?: () => void;
  /**
   * Fired when the page starts and finishes laying itself out again after its
   * box changed size (a rotation, a split screen). The host covers that work
   * with a veil instead of letting the reader watch the page rearrange. A
   * report that really laid the page out arrives after the frame that drew it.
   */
  onRefitChange?: (refitting: boolean, origin: RefitOrigin, didLayout: boolean) => void;
  /**
   * Whether this page should take the host's re-layout requests. It carries the
   * mode the host wants, so the page never has to read an orientation from a
   * viewport that may still be reporting the old size.
   */
  listenForRelayout?: boolean;
  onPanStart?: (x: number, y: number) => void;
  onPanUpdate?: (dx: number, dy: number) => void;
  onPanEnd?: (dx: number, vx: number) => void;
  onPanCancel?: () => void;
};

type PageMessage =
  | {
      type: 'word';
      surahNumber: number;
      ayahNumber: number;
      wordId: string;
      rect: ElementRect;
      gesture: 'tap' | 'longPress';
    }
  | {
      type: 'ayah';
      surahNumber: number;
      ayahNumber: number;
      rect: ElementRect;
      gesture: 'tap' | 'longPress';
    }
  | {
      type: 'card-word-audio';
      reading: 'hafs' | 'shuba';
      surahNumber: number;
      ayahNumber: number;
      position: number;
    }
  | { type: 'card-word-audio-stop' }
  | { type: 'background' }
  | { type: 'ready' }
  | { type: 'refit-start'; origin?: RefitOrigin }
  | { type: 'refit-end'; origin?: RefitOrigin; laidOut?: boolean }
  | { type: 'font-failed' }
  | { type: 'pan-start'; x: number; y: number }
  | { type: 'pan-update'; dx: number; dy: number }
  | { type: 'pan-end'; dx: number; vx: number }
  | { type: 'pan-cancel' }
  /** Development only: one report when a scroll settles, never per frame. */
  | { type: 'perf-scroll'; ms: number; distance: number };

/**
 * Set once a WebView on this phone fails to load a font from a file. From then
 * on every page is built with the font inside its HTML, as before.
 */
const FONT_FAILED_MARKER = 'file-fonts-failed';

function fontFailedMarker(): File | null {
  try {
    return new File(new Directory(Paths.cache, 'mushaf-fonts'), FONT_FAILED_MARKER);
  } catch {
    return null;
  }
}

/** The failure is remembered across app launches, so the first open skips the failed attempt. */
function readFontFailure(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return fontFailedMarker()?.exists === true;
  } catch {
    return false;
  }
}

function saveFontFailure(): void {
  try {
    const marker = fontFailedMarker();
    if (marker && !marker.exists) {
      marker.create({ intermediates: true, overwrite: true });
    }
  } catch {
    // Not remembering is harmless: the next launch just tries the file again.
  }
}

let fileFontsUnavailable = readFontFailure();

export const MushafPageViewer = memo(function MushafPageViewer({
  page,
  fonts,
  fontSize,
  scrollPage = false,
  markerScale = 1,
  showTajweed,
  showShubaDiff = false,
  cardWordAudio = null,
  onCardWordAudioPress,
  onCardWordAudioStop,
  isDark,
  highlights,
  selectedElementIds,
  topicBands = NO_TOPIC_BANDS,
  hiddenAyahIds = [],
  tasmi3Active = false,
  activeAyahId,
  activeWordId = null,
  recitationFocus = false,
  tasmi3Reveal = null,
  onWordPress,
  onAyahPress,
  onInteractionError,
  onBackgroundPress,
  onReady,
  onRefitChange,
  listenForRelayout,
  onPanStart,
  onPanUpdate,
  onPanEnd,
  onPanCancel,
}: Props) {
  const webViewRef = useRef<WebView<unknown>>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(false);
  // Highlights are applied as an overlay, never baked into the document. A page
  // that is pre-rendered as a neighbour must stay byte-identical once it becomes
  // the current page, otherwise the WebView would reload mid-transition.
  const highlightEntries = useMemo(
    () => buildHighlightElements(page, highlights),
    [highlights, page],
  );
  const [fontFilesFailed, setFontFilesFailed] = useState(fileFontsUnavailable);
  const fontsFromFile =
    !fontFilesFailed && Platform.OS !== 'web' && fonts.fontUri !== null &&
    (fonts.basmalaFontUri !== null || page.basmalaWords === null);
  // The Shuba font travels as a file beside the page font, so the card's
  // @font-face points at that file and the font is there before the card is
  // ever opened. The bundled copy stands in when the file could not be written,
  // and it is the only route on the web.
  const shubaFontSrc = useMemo(
    () =>
      Platform.OS === 'web'
        ? SHUBA_SUBSET_FONT_SRC
        : shubaSubsetFontUri() ?? SHUBA_SUBSET_FONT_SRC,
    [],
  );
  // Reload only when memorisation starts or exits, so the concealment class is
  // present before the WebView's first paint instead of waiting for injection.
  const html = useMemo(() => {
    const fontUrl = fontsFromFile && fonts.fontUri ? fonts.fontUri : null;
    const basmalaUrl = fontsFromFile ? fonts.basmalaFontUri : null;
    return createMushafHtml(
      page,
      fontUrl ?? `data:font/woff2;base64,${fonts.fontBase64}`,
      page.basmalaWords === null
        ? null
        : basmalaUrl ?? `data:font/woff2;base64,${fonts.basmalaFontBase64 ?? ''}`,
      fontsFromFile,
      fontSize,
      markerScale,
      showTajweed,
      isDark,
      tasmi3Active,
      shubaFontSrc,
    );
  }, [
    fonts,
    fontsFromFile,
    fontSize,
    isDark,
    markerScale,
    page,
    shubaFontSrc,
    showTajweed,
    tasmi3Active,
  ]);
  // A stable source object prevents react-native-webview from reloading the
  // document on unrelated parent re-renders, which would flash and re-fit.
  const source = useMemo(
    () => (fontsFromFile ? { html, baseUrl: Paths.cache.uri } : { html }),
    [fontsFromFile, html],
  );

  const handleReady = useCallback((): void => {
    if (readyRef.current) {
      return;
    }
    readyRef.current = true;
    onReady?.();
  }, [onReady]);

  const handleMessage = useCallback(
    (message: PageMessage): void => {
      if (message.type === 'ready') {
        handleReady();
        return;
      }
      if (message.type === 'refit-start') {
        onRefitChange?.(true, message.origin === 'host' ? 'host' : 'self', false);
        return;
      }
      if (message.type === 'refit-end') {
        onRefitChange?.(
          false,
          message.origin === 'host' ? 'host' : 'self',
          message.laidOut === true,
        );
        return;
      }
      if (message.type === 'font-failed') {
        // The phone's WebView would not read the font file: rebuild this page
        // (and every later one) with the font inside the HTML.
        fileFontsUnavailable = true;
        saveFontFailure();
        setFontFilesFailed(true);
        return;
      }
      if (message.type === 'pan-start') {
        onPanStart?.(message.x, message.y);
        return;
      }
      if (message.type === 'pan-update') {
        onPanUpdate?.(message.dx, message.dy);
        return;
      }
      if (message.type === 'pan-end') {
        onPanEnd?.(message.dx, message.vx);
        return;
      }
      if (message.type === 'pan-cancel') {
        onPanCancel?.();
        return;
      }
      if (message.type === 'perf-scroll') {
        perfRecord(
          'page scroll (start to settle)',
          message.ms,
          `page ${page.pageNumber}, ${Math.round(message.distance)}px`,
        );
        return;
      }
      if (message.type === 'background') {
        onBackgroundPress?.();
        return;
      }
      if (message.type === 'card-word-audio-stop') {
        onCardWordAudioStop?.();
        return;
      }
      if (message.type === 'card-word-audio') {
        onCardWordAudioPress?.({
          reading: message.reading === 'hafs' ? 'hafs' : 'shuba',
          surahNumber: message.surahNumber,
          ayahNumber: message.ayahNumber,
          position: message.position,
        });
        return;
      }
      const ayahExists = page.ayahs.some(
        (ayah) =>
          ayah.surahNumber === message.surahNumber &&
          ayah.ayahNumber === message.ayahNumber,
      );
      if (!ayahExists) {
        onInteractionError('تعذر مطابقة التحديد مع بيانات صفحة المصحف.');
        return;
      }

      if (message.type === 'word') {
        const wordExists = page.ayahs.some(
          (ayah) =>
            ayah.surahNumber === message.surahNumber &&
            ayah.ayahNumber === message.ayahNumber &&
            ayah.words.some((word) => word.id === message.wordId),
        );
        if (!wordExists) {
          onInteractionError('تعذر مطابقة الكلمة مع بيانات صفحة المصحف.');
          return;
        }
        onWordPress(
          message.surahNumber,
          message.ayahNumber,
          message.wordId,
          message.rect,
          message.gesture,
        );
        return;
      }

      onAyahPress(message.surahNumber, message.ayahNumber, message.rect, message.gesture);
    },
    [
      handleReady,
      onAyahPress,
      onBackgroundPress,
      onInteractionError,
      onPanCancel,
      onPanEnd,
      onPanStart,
      onPanUpdate,
      onRefitChange,
      onCardWordAudioPress,
      onCardWordAudioStop,
      onWordPress,
      page.ayahs,
      page.pageNumber,
    ],
  );

  const lastSyncedRef = useRef(new Map<string, string>());
  const shouldSync = useCallback((key: string, value: unknown, force: boolean): boolean => {
    const serialized = JSON.stringify(value) ?? 'undefined';
    if (!force && lastSyncedRef.current.get(key) === serialized) {
      return false;
    }
    lastSyncedRef.current.set(key, serialized);
    return true;
  }, []);

  const syncSelectedElement = useCallback((force = false) => {
    if (!shouldSync('selectedElementIds', selectedElementIds, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', selectedElementIds },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.selectMushafElements?.(${JSON.stringify(selectedElementIds)}); true;`,
      );
    }
  }, [selectedElementIds, shouldSync]);

  const syncRecitationAyah = useCallback((force = false) => {
    if (!shouldSync('activeAyahId', activeAyahId, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', activeAyahId },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.selectRecitationAyah?.(${JSON.stringify(activeAyahId)}); true;`,
      );
    }
  }, [activeAyahId, shouldSync]);

  const syncRecitationWord = useCallback((force = false) => {
    if (!shouldSync('activeWordId', activeWordId, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', activeWordId },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.selectRecitationWord?.(${JSON.stringify(activeWordId)}); true;`,
      );
    }
  }, [activeWordId, shouldSync]);

  const syncRecitationFocus = useCallback((force = false) => {
    if (!shouldSync('recitationFocus', recitationFocus, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', recitationFocus },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.setRecitationFocus?.(${JSON.stringify(recitationFocus)}); true;`,
      );
    }
  }, [recitationFocus, shouldSync]);

  const syncHiddenAyahs = useCallback((force = false) => {
    if (!shouldSync('hiddenAyahIds', hiddenAyahIds, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', hiddenAyahIds },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.setTasmi3Hidden?.(${JSON.stringify(hiddenAyahIds)}); true;`,
      );
    }
  }, [hiddenAyahIds, shouldSync]);

  const syncTasmi3Reveal = useCallback((force = false) => {
    if (!shouldSync('tasmi3Reveal', tasmi3Reveal, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', tasmi3Reveal },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.setTasmi3Reveal?.(${JSON.stringify(tasmi3Reveal)}); true;`,
      );
    }
  }, [tasmi3Reveal, shouldSync]);

  const syncHighlights = useCallback((entries: HighlightElementMap, force = false) => {
    if (!shouldSync('highlights', entries, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', highlights: entries },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.applyMushafHighlights?.(${JSON.stringify(entries)}); true;`,
      );
    }
  }, [shouldSync]);

  const syncTopicBands = useCallback((force = false) => {
    if (!shouldSync('topicBands', topicBands, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', topicBands },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.applyTopicBands?.(${JSON.stringify(topicBands)}); true;`,
      );
    }
  }, [topicBands, shouldSync]);

  const syncShubaDiff = useCallback((force = false) => {
    if (!shouldSync('showShubaDiff', showShubaDiff, force)) return;
    if (Platform.OS === 'web') {
      const frame = iframeRef.current?.contentWindow;
      frame?.postMessage({ source: 'mushaf-page-parent', shubaDiff: showShubaDiff }, '*');
    } else {
      webViewRef.current?.injectJavaScript(
        `window.setShubaDiff?.(${JSON.stringify(showShubaDiff)}); true;`,
      );
    }
  }, [showShubaDiff, shouldSync]);

  const syncOverlays = useCallback(() => {
    syncSelectedElement(true);
    syncRecitationAyah(true);
    syncRecitationWord(true);
    syncRecitationFocus(true);
    syncHiddenAyahs(true);
    syncTasmi3Reveal(true);
    syncHighlights(highlightEntries, true);
    syncTopicBands(true);
    syncShubaDiff(true);
  }, [
    highlightEntries,
    syncHighlights,
    syncRecitationAyah,
    syncRecitationFocus,
    syncRecitationWord,
    syncHiddenAyahs,
    syncSelectedElement,
    syncShubaDiff,
    syncTasmi3Reveal,
    syncTopicBands,
  ]);

  useEffect(() => {
    syncHighlights(highlightEntries);
  }, [highlightEntries, syncHighlights]);

  useEffect(syncTopicBands, [syncTopicBands]);

  useEffect(() => {
    syncHiddenAyahs();
  }, [hiddenAyahIds, syncHiddenAyahs]);

  useEffect(() => {
    syncTasmi3Reveal();
  }, [syncTasmi3Reveal]);

  useEffect(syncShubaDiff, [syncShubaDiff]);

  // The listen buttons in the difference card follow the sound they started:
  // one spins while its sound opens and turns into a stop square while the word
  // is heard. The page keeps no player of its own, so the host is the one that
  // knows when a word ends.
  const syncCardWordAudio = useCallback((force = false) => {
    const value = { key: cardWordAudio?.key ?? null, phase: cardWordAudio?.phase ?? 'idle' };
    if (!shouldSync('cardWordAudio', value, force)) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        { source: 'mushaf-page-parent', cardWordAudio: value },
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.setCardWordAudio?.(${JSON.stringify(value)}); true;`,
      );
    }
  }, [cardWordAudio, shouldSync]);

  // A page that reloads its document (a size change, the tajweed toggle) is
  // handed the current sound state again, exactly like the difference marks.
  useEffect(() => {
    syncCardWordAudio(true);
  }, [html, syncCardWordAudio]);

  const onNativeMessage = useCallback(
    (event: WebViewMessageEvent): void => {
      try {
        const message: unknown = JSON.parse(event.nativeEvent.data);
        if (!isPageMessage(message)) {
          onInteractionError('وصل تحديد غير صالح من صفحة المصحف.');
          return;
        }
        handleMessage(message);
      } catch (error) {
        onInteractionError(
          friendlyError(error, 'تعذر قراءة التحديد.'),
        );
      }
    },
    [handleMessage, onInteractionError],
  );

  useEffect(syncSelectedElement, [syncSelectedElement]);

  // The host asks for a re-layout when the phone is turned. Nothing here waits
  // for a resize event the WebView may never deliver, and the ask is not state:
  // it comes straight from the turn, which is what lets the veil go up before
  // this screen has re-rendered for the new shape.
  useEffect(() => {
    if (!listenForRelayout) {
      return;
    }
    return onPageRelayoutRequest((scrollMode) => {
      if (Platform.OS === 'web') {
        iframeRef.current?.contentWindow?.postMessage(
          { source: 'mushaf-page-parent', relayout: true, scrollMode },
          '*',
        );
      } else {
        webViewRef.current?.injectJavaScript(`window.relayoutMushafPage?.(${scrollMode}); true;`);
      }
    });
  }, [listenForRelayout]);

  // The tour cannot press a word: the page owns the hit testing, so it asks the
  // page to report the first word as if it had been held down, and the normal
  // selection path does the rest.
  useEffect(() => {
    return onPageCommand((command) => {
      const call =
        command === 'shuba-word-press'
          ? 'window.tourPressShubaWord?.();'
          : command === 'shuba-play'
            ? 'window.tourPlayShubaDiff?.();'
            : 'window.tourPressWord?.();';
      if (Platform.OS === 'web') {
        iframeRef.current?.contentWindow?.postMessage(
          { source: 'mushaf-page-parent', tourCommand: command },
          '*',
        );
      } else {
        webViewRef.current?.injectJavaScript(`${call} true;`);
      }
    });
  }, []);

  useEffect(syncRecitationAyah, [syncRecitationAyah]);

  useEffect(syncRecitationWord, [syncRecitationWord]);

  useEffect(syncRecitationFocus, [syncRecitationFocus]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }

    function onWindowMessage(event: MessageEvent<unknown>): void {
      if (
        event.source !== iframeRef.current?.contentWindow ||
        !isRecord(event.data) ||
        event.data.source !== 'mushaf-page' ||
        !isPageMessage(event.data.message)
      ) {
        return;
      }
      handleMessage(event.data.message);
    }

    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, [handleMessage]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        {createElement('iframe', {
          ref: iframeRef,
          title: `صفحة ${page.pageNumber} من المصحف`,
          srcDoc: html,
          onLoad: syncOverlays,
          style: {
            width: '100%',
            height: '100%',
            border: 'none',
            backgroundColor: 'transparent',
          },
        })}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDark ? '#191309' : '#fffdf7' },
      ]}>
      <WebView<unknown>
        ref={webViewRef}
        accessibilityLabel={`صفحة ${page.pageNumber} من المصحف`}
        originWhitelist={['*']}
        source={source}
        // The font files live in the app cache. The page is given a file base
        // address so the WebView may read them; nothing else is exposed.
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        allowingReadAccessToURL={Paths.cache.uri}
        onLoad={syncOverlays}
        onMessage={onNativeMessage}
        javaScriptEnabled
        scrollEnabled={scrollPage}
        nestedScrollEnabled={scrollPage}
        style={[
          styles.webView,
          { backgroundColor: isDark ? '#191309' : '#fffdf7' },
        ]}
      />
    </View>
  );
});

function createMushafHtml(
  page: MushafPage,
  fontSrc: string,
  basmalaFontSrc: string | null,
  fontsFromFile: boolean,
  fontSize: number,
  markerScale: number,
  showTajweed: boolean,
  isDark: boolean,
  tasmi3Active: boolean,
  shubaFontSrc: string,
): string {
  const sourceLineCount = Math.max(...page.lines.map((line) => line.lineNumber), 15);
  const rowOffset =
    page.pageNumber <= 2 ? getMushafPageCenteringOffset(page, sourceLineCount) : 0;
  const nameArtSurahs = new Set(
    (page.surahs ?? []).map((item) => item.surahNumber).filter((number) => SURAH_NAME_ART[number]),
  );
  const nameArtSymbols = [...nameArtSurahs]
    .map((number) => `<symbol id="sn-${number}" viewBox="${SURAH_NAME_ART[number][0]}">${SURAH_NAME_ART[number][1]}</symbol>`)
    .join('');
  const linesHtml = renderMushafLinesHtml(page, rowOffset, nameArtSurahs, shubaDiffWord);
  const baseFontSize = Math.min(Math.round(fontSize * 1.5), 120);

  // Development only, and absent from production documents entirely: report
  // one timing when a scroll settles, so scroll smoothness can be measured on
  // a real phone without a message per frame. The listener is passive and
  // reads nothing that forces layout.
  const scrollPerfScript =
    process.env.NODE_ENV !== 'production'
      ? [
          'let scrollPerfStart = null;',
          'let scrollPerfFrom = 0;',
          'let scrollPerfTimer = null;',
          'window.addEventListener("scroll", () => {',
          '  if (scrollPerfStart === null) {',
          '    scrollPerfStart = performance.now();',
          '    scrollPerfFrom = window.scrollY;',
          '  }',
          '  if (scrollPerfTimer !== null) clearTimeout(scrollPerfTimer);',
          '  scrollPerfTimer = setTimeout(() => {',
          '    postPageMessage({',
          '      type: "perf-scroll",',
          '      ms: performance.now() - scrollPerfStart,',
          '      distance: Math.abs(window.scrollY - scrollPerfFrom),',
          '    });',
          '    scrollPerfStart = null;',
          '    scrollPerfTimer = null;',
          '  }, 150);',
          '}, { passive: true });',
        ].join('\n')
      : '';
  const surahName = page.surahs && page.surahs.length > 0 ? page.surahs[0].nameArabic : '';
  const surahHeaderLabel = surahName ? `سورة ${surahName}` : '';
  const juzHeaderLabel = `الجزء ${toArabicNumberString(page.juzNumber)} · الحزب ${toArabicNumberString(page.hizbNumber)}`;
  const pageNumberString = toArabicNumberString(page.pageNumber);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
@font-face {
  font-family: "QcfTajweedPage";
  src: url("${fontSrc}") format("woff2");
  font-display: block;
}
${basmalaFontSrc ? `@font-face {
  font-family: "QcfBasmala";
  src: url("${basmalaFontSrc}") format("woff2");
  font-display: block;
}` : ''}
${shubaSubsetFontFace(shubaFontSrc)}
@font-palette-values --QcfLight {
  font-family: "QcfTajweedPage";
  base-palette: 0;
}
@font-palette-values --QcfDark {
  font-family: "QcfTajweedPage";
  base-palette: 1;
}
@font-palette-values --QcfBasmalaLight {
  font-family: "QcfBasmala";
  base-palette: 0;
}
@font-palette-values --QcfBasmalaDark {
  font-family: "QcfBasmala";
  base-palette: 1;
}
* {
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }
body {
  position: relative;
  touch-action: manipulation;
  background: ${isDark ? '#191309' : '#fffdf7'};
}
/* The gold mushaf frame is drawn by the app around this page. The page itself
   only carries the text. */
.page {
  --quran-font-size: ${baseFontSize}px;
  position: absolute;
  left: 50%;
  top: 50%;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  max-width: 640px;
  margin: 0;
  padding: 4px 6px;
  transform: translate(-50%, -50%);
  container-type: size;
  color: ${isDark ? '#f2ead8' : '#1e3026'};
  background: ${isDark ? '#191309' : '#fffdf7'};
  isolation: isolate;
  opacity: 0;
  touch-action: manipulation;
}
/* The page stays hidden until its fit has settled. This ring shows only when
   that wait outlasts a couple of frames, so a fast layout stays silent and a
   slow one says the page is on its way instead of showing a blank sheet. */
body::after {
  content: "";
  position: fixed;
  left: 50%;
  top: 50%;
  width: 26px;
  height: 26px;
  margin: -13px 0 0 -13px;
  border-radius: 50%;
  border: 2px solid ${isDark ? 'rgba(197, 182, 144, 0.22)' : 'rgba(138, 112, 61, 0.22)'};
  border-top-color: ${isDark ? 'rgba(197, 182, 144, 0.8)' : 'rgba(138, 112, 61, 0.8)'};
  animation: mushaf-wait 0.9s linear infinite;
  opacity: 0;
  transition: opacity 100ms ease;
  pointer-events: none;
  z-index: 9;
}
html:not(.page-ready) body::after {
  opacity: 1;
  transition-delay: 200ms;
}
@keyframes mushaf-wait {
  to { transform: rotate(360deg); }
}
.page.is-ready {
  opacity: 1;
}
@supports (width: 1cqi) {
  .page {
    /* The rows share what is left after the page chrome (padding, header,
       footer). Subtracting less than the chrome overstates every row, and a
       font capped by that row paints its vowels over the neighbouring lines
       on a short screen. The fit script recomputes this from the measured
       box; this is the size the page carries before it runs. */
    --line-row-height: calc((100cqb - ${MUSHAF_PAGE_CHROME_HEIGHT}px) / ${sourceLineCount});
    --quran-font-size: min(
      ${baseFontSize}px,
      calc(var(--line-row-height) / ${(MUSHAF_FALLBACK_INK_RATIO * MUSHAF_LINE_AIR_RATIO).toFixed(4)}),
      ${MUSHAF_MAX_FONT_WIDTH_RATIO * 100}cqi
    );
  }
}
/* Sideways the page is wider than it is tall. It is laid out at the full
   width, which sets the text size, so it runs taller than the screen and the
   reader scrolls down through it instead of seeing the whole page at once.
   The mode is a class on the document, not a different document: turning the
   phone re-lays this page out instead of loading it again. */
html.scroll-mode, html.scroll-mode body { height: auto; overflow-x: hidden; overflow-y: auto; -webkit-overflow-scrolling: touch; }
/* Only vertical panning belongs to the scroller. A sideways drag is left to the
   page's own reporting, which is what turns to the next page; with plain
   touch-action the scroller claims the drag, the pointer stream is cancelled,
   and no turn is ever reported. */
html.scroll-mode body { touch-action: pan-y; }
html.scroll-mode .page {
  position: relative;
  left: auto;
  top: auto;
  transform: none;
  height: auto;
  max-width: none;
  padding: 10px 12px 24px;
  container-type: inline-size;
}
html.scroll-mode .page .lines {
  flex: 0 0 auto;
  grid-template-rows: repeat(${sourceLineCount}, var(--mushaf-row-height, calc(var(--quran-rendered-font-size, var(--quran-font-size)) * ${MUSHAF_FALLBACK_ROW_FONT_RATIO})));
}
@supports (width: 1cqi) {
  html.scroll-mode .page {
    --quran-font-size: min(${baseFontSize}px, ${MUSHAF_MAX_FONT_WIDTH_RATIO * 100}cqi);
  }
}
.page-header {
  display: flex;
  flex: 0 0 17px;
  align-items: center;
  justify-content: space-between;
  position: relative;
  z-index: 1;
  padding: 0 4px;
  border-bottom: 1px solid ${isDark ? 'rgba(138, 112, 61, 0.22)' : 'rgba(197, 163, 99, 0.3)'};
  margin-bottom: 1px;
}
.header-label {
  min-width: 0;
  color: ${isDark ? '#c5b690' : '#6f582e'};
  font: 600 11px "Noto Naskh Arabic", "Amiri", "Traditional Arabic", sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.header-ornament {
  color: ${isDark ? '#8a703d' : '#bba064'};
  opacity: 0.85;
}
/* A small ringed dot, drawn in CSS, replaces the old star-like glyph. */
.header-ornament, .page-num-bracket {
  position: relative;
  display: inline-block;
  flex: none;
  width: 9px;
  height: 9px;
  border: 1px solid currentColor;
  border-radius: 50%;
  box-sizing: border-box;
}
.header-ornament::after, .page-num-bracket::after {
  content: '';
  position: absolute;
  inset: 1.5px;
  border-radius: 50%;
  background: currentColor;
}
.lines {
  display: grid;
  position: relative;
  flex: 1 1 auto;
  grid-template-rows: repeat(${sourceLineCount}, minmax(0, 1fr));
  align-content: stretch;
  width: 100%;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}
.line {
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  direction: rtl;
  font-size: var(--quran-rendered-font-size, var(--quran-font-size));
  text-align: center;
  line-height: ${MUSHAF_LINE_HEIGHT_RATIO};
  min-width: 0;
  overflow: hidden;
  unicode-bidi: normal;
}
.line-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  max-width: none;
  white-space: nowrap;
  font-size: inherit;
  line-height: inherit;
}
/* A Mushaf line whose glyphs already cover the text column is spread over the
   full column, exactly like the printed page, so every full line ends on the
   same two margins and the page reads as one even block. Lines that are short
   in the print (a surah ending, a lone word) stay centred and are never
   stretched. */
.line.is-justified .line-inner {
  width: 100%;
  justify-content: space-between;
}
${showTajweed ? '' : `/* Tajweed off: one grayscale filter per printed line (15) instead of one
   per word (~150), so scrolling and turning repaint far fewer filtered
   layers. The ayah markers on the line are greyed with the words. */
.line { filter: grayscale(1); }`}
.surah-title, .opening-basmala {
  display: flex;
  align-items: center;
  justify-content: center;
  grid-column: 1;
  min-width: 0;
  text-align: center;
}
.surah-title {
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  z-index: 1;
  width: 100%;
  /* The title owns exactly one printed row. A vertical margin, or artwork
     taller than that row, paints over the lines above and below it — worst
     sideways, where the full width makes the artwork far taller than a row. */
  margin: 0;
  min-height: 0;
  max-height: 100%;
  overflow: hidden;
}
.surah-title-container {
  display: block;
  width: 100%;
  max-height: 100%;
  position: relative;
  aspect-ratio: 8.7267 / 1;
  container-type: inline-size;
}
/* Sideways the row height is known, so the artwork is sized to fit its row
   instead of stretching across the whole width and over its neighbours. */
html.scroll-mode .surah-title-container {
  width: min(100%, calc(var(--mushaf-row-height, 999px) * 8.7267));
}
.st-art {
  position: absolute;
  inset: 0;
  /* The header artwork is a ~42 KB data URI; it is only carried by documents
     that actually print a surah title, not by every page in the strip. */
  background: ${page.ayahs.some((ayah) => ayah.ayahNumber === 1) ? `url("${SURAH_HEADER_ART_URI}") center / 100% 100% no-repeat` : 'none'};
}
.st-name {
  position: absolute;
  left: 27.5%;
  width: 45%;
  top: 0;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "Noto Naskh Arabic", serif;
  font-weight: 700;
  font-size: 6.6cqi;
  color: #1c1a10;
  white-space: nowrap;
  padding-bottom: 0.4cqi;
}
.st-glyph {
  width: 100%;
  height: 86%;
  fill: #1c1a10;
}
.st-med {
  position: absolute;
  top: 50%;
  width: 8.4cqi;
  height: 8.4cqi;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: #1f8a45;
  box-shadow: 0 0 0 0.45cqi #fbf8ee, 0 0 0 0.65cqi #2a2a1e, 0 0 0 1cqi #c8a45c;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-family: "Noto Naskh Arabic", serif;
  line-height: 1;
  z-index: 2;
}
.st-start { left: 21%; }
.st-end { left: 79%; }
.st-label { font-size: 2.3cqi; font-weight: 600; margin-bottom: 0.3cqi; }
.st-value { font-size: 3.2cqi; font-weight: 700; }
.opening-basmala {
  color: ${isDark ? '#f2ead8' : '#263a30'};
  font-family: "QcfTajweedPage";
  font-palette: ${isDark ? '--QcfDark' : '--QcfLight'};
  font-size: calc(var(--quran-rendered-font-size, var(--quran-font-size)) * 1.05);
  min-height: 0;
  max-height: 100%;
  line-height: ${MUSHAF_LINE_HEIGHT_RATIO};
  /* No vertical padding: 24px of it inside one printed row pushed the
     basmala's ink into the rows around it on short and sideways screens.
     The row centres it, which is where the padding used to leave it. */
  padding: 0;
  white-space: nowrap;
  overflow: hidden;
  ${showTajweed ? '' : 'filter: grayscale(1);'}
}
.word, .ayah-marker, .basmala-word {
  display: inline-block;
  flex: 0 0 auto;
  border: 0;
  padding: 0;
  background: transparent;
  -webkit-tap-highlight-color: transparent;
  vertical-align: middle;
}
.word {
  font-family: "QcfTajweedPage";
  font-palette: ${isDark ? '--QcfDark' : '--QcfLight'};
  font-size: var(--quran-rendered-font-size, var(--quran-font-size));
  line-height: ${MUSHAF_LINE_HEIGHT_RATIO};
  direction: rtl;
  white-space: nowrap;
  letter-spacing: 0;
  font-kerning: normal;
  font-variant-ligatures: contextual;
  text-rendering: geometricPrecision;
  unicode-bidi: isolate;
}
.ayah-marker {
  min-width: 1em;
  min-height: 1em;
  color: ${isDark ? '#e3d5ab' : '#514327'};
  font-family: "QcfTajweedPage";
  font-palette: ${isDark ? '--QcfDark' : '--QcfLight'};
  font-size: ${0.88 * markerScale}em;
  line-height: inherit;
  vertical-align: baseline;
}
.basmala-word {
  font-family: "QcfBasmala";
  font-palette: ${isDark ? '--QcfBasmalaDark' : '--QcfBasmalaLight'};
  font-size: inherit;
  line-height: 1.2;
}
.rub-marker { font-size: ${markerScale}em; }
.selected {
  border-radius: 4px;
  background: ${isDark ? 'rgba(217, 169, 74, 0.22)' : 'rgba(86, 125, 78, 0.2)'};
  box-shadow: 0 0 0 1.5px ${isDark ? 'rgba(217, 169, 74, 0.9)' : 'rgba(75, 110, 67, 0.7)'};
  outline: none;
}
.tasmi3-hidden {
  visibility: hidden;
  user-select: none;
  pointer-events: none;
}
body.tasmi3-hidden-page .word,
body.tasmi3-hidden-page .basmala-word,
body.tasmi3-hidden-page .st-name,
body.tasmi3-hidden-page .surah-title,
body.tasmi3-hidden-page .opening-basmala,
body.tasmi3-hidden-page .rub-marker,
body.tasmi3-hidden-page .page-header,
body.tasmi3-hidden-page .page-footer,
body.tasmi3-hidden-page #topic-band-layer,
body.tasmi3-hidden-page #highlight-layer,
body.tasmi3-hidden-page #selection-layer,
body.tasmi3-hidden-page #recitation-layer,
body.tasmi3-hidden-page #recitation-word-layer {
  visibility: hidden;
  user-select: none;
  pointer-events: none;
}
/* Words the reader has reached during memorisation are uncovered one by one by
   the model's count of what was heard; the page stays hidden around them, so
   the words simply appear as they are read. */
body.tasmi3-hidden-page .word.tasmi3-revealed {
  visibility: visible;
}
.word.tasmi3-reviewed {
  border-radius: 4px;
  background: rgba(38, 139, 85, 0.2);
  box-shadow: inset 0 -2px 0 #16865e;
}
.word.tasmi3-flagged {
  border-radius: 4px;
  background: rgba(198, 40, 40, 0.18);
  box-shadow: inset 0 -2px 0 #c62828;
}
/* Words the Shuba mushaf writes with different letters. The mark is a gold line
   under the word, with a wash that rises from the line and fades out before it
   reaches the line above, so the page still reads as text rather than as a row
   of boxes. */
body.shuba-diff-on .word[data-hafs] {
  position: relative;
  background-image: linear-gradient(
    to top,
    rgba(41, 98, 158, 0.28) 0%,
    rgba(41, 98, 158, 0.10) 38%,
    rgba(41, 98, 158, 0) 72%
  );
}
body.shuba-diff-on .word[data-hafs]::after {
  content: "";
  position: absolute;
  left: -1px;
  right: -1px;
  bottom: -0.12em;
  height: 3px;
  border-radius: 2px;
  background: #29629e;
}
body.shuba-diff-on .word[data-hafs].shuba-diff-active {
  background-image: linear-gradient(
    to top,
    rgba(41, 98, 158, 0.40) 0%,
    rgba(41, 98, 158, 0.16) 40%,
    rgba(41, 98, 158, 0) 76%
  );
}
#shuba-diff-pop {
  position: fixed;
  z-index: 70;
  width: 216px;
  padding: 10px 12px 12px;
  border-radius: 14px;
  border: 1px solid rgba(41, 98, 158, 0.45);
  background: ${isDark ? '#0f2f24' : '#ffffff'};
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);
  direction: rtl;
}
#shuba-diff-pop[hidden] { display: none; }
#shuba-diff-pop .shuba-diff-title {
  margin-bottom: 6px;
  font-size: 11px;
  color: ${isDark ? '#9fbfae' : '#6c7d76'};
}
#shuba-diff-pop .shuba-diff-kind {
  display: inline-block;
  margin-bottom: 8px;
  padding: 2px 8px;
  border-radius: 7px;
  font-size: 10.5px;
  background: rgba(41, 98, 158, 0.12);
  color: ${isDark ? '#a9cdf2' : '#29629e'};
}
#shuba-diff-pop .shuba-diff-kind:empty { display: none; }
#shuba-diff-pop .shuba-diff-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 3px 0;
}
#shuba-diff-pop .shuba-diff-tag {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 7px;
  font-size: 10.5px;
  background: rgba(14, 122, 87, 0.14);
  color: ${isDark ? '#7fe0bb' : '#0e7a57'};
}
#shuba-diff-pop .shuba-diff-tag.shuba {
  background: rgba(41, 98, 158, 0.16);
  color: ${isDark ? '#a9cdf2' : '#29629e'};
}
${shubaDiffFontRules(isDark)}
/* Each line ends with its own listen button, at the same far edge: the word
   reads undisturbed beside its tag, and the two buttons line up as one column.
   A button carries no data-kind: a press on it is a sound, never a selection. */
#shuba-diff-pop .card-word-listen {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 25px;
  height: 25px;
  padding: 0;
  border-radius: 8px;
  border: 1px solid ${isDark ? 'rgba(169, 205, 242, 0.34)' : 'rgba(41, 98, 158, 0.34)'};
  background: ${isDark ? 'rgba(169, 205, 242, 0.12)' : 'rgba(41, 98, 158, 0.10)'};
  color: ${isDark ? '#a9cdf2' : '#29629e'};
  -webkit-tap-highlight-color: transparent;
}
#shuba-diff-pop .card-word-listen[data-state="playing"] {
  border-color: ${isDark ? 'rgba(169, 205, 242, 0.6)' : 'rgba(41, 98, 158, 0.6)'};
  background: ${isDark ? 'rgba(169, 205, 242, 0.26)' : 'rgba(41, 98, 158, 0.22)'};
}
#shuba-diff-pop .shuba-diff-spin {
  animation: shuba-diff-spin 0.9s linear infinite;
}
@keyframes shuba-diff-spin {
  to { transform: rotate(360deg); }
}
#tasmi3-word-pop {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: 16px;
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid rgba(212, 175, 55, 0.45);
  border-radius: 18px;
  background: linear-gradient(180deg, #0f2f24, #0b231a);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
}
#tasmi3-word-pop[hidden] { display: none; }
#tasmi3-word-pop .tasmi3-pop-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 15px;
}
#tasmi3-word-pop .tasmi3-pop-label { color: #9fbfae; }
#tasmi3-word-pop .tasmi3-pop-value { color: #f1ecdd; font-weight: 700; }
#tasmi3-word-pop .tasmi3-pop-row.heard .tasmi3-pop-value { color: #e8c9a8; }
#tasmi3-word-pop .tasmi3-pop-row.count .tasmi3-pop-value { color: #d8cfa8; font-weight: 500; }
#tasmi3-word-pop .tasmi3-pop-word {
  font-size: 34px;
  line-height: 1.4;
  text-align: center;
  color: #f6e7b0;
}
#tasmi3-word-pop .tasmi3-pop-word.qcf {
  font-family: "QcfTajweedPage";
  font-palette: --QcfDark;
  font-size: 40px;
  line-height: 1.6;
  direction: rtl;
  white-space: nowrap;
  unicode-bidi: isolate;
}
#tasmi3-word-pop .tasmi3-pop-boxes {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  direction: rtl;
}
#tasmi3-word-pop .tasmi3-pop-box {
  min-width: 40px;
  height: 44px;
  padding: 0 4px;
  box-sizing: border-box;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
}
#tasmi3-word-pop .tasmi3-pop-box.exp { border: 1px solid rgba(212, 175, 55, 0.55); color: #f1ecdd; background: rgba(212, 175, 55, 0.08); }
#tasmi3-word-pop .tasmi3-pop-box.ok { border: 1px solid #2fa06e; color: #bff0d6; background: rgba(47, 160, 110, 0.22); }
#tasmi3-word-pop .tasmi3-pop-box.no { border: 1px solid #d65a5a; color: #ffc9c9; background: rgba(198, 40, 40, 0.22); }
#tasmi3-word-pop .tasmi3-pop-issue {
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(198, 40, 40, 0.15);
  color: #ffd6d6;
  font-size: 14px;
  line-height: 1.7;
}
#tasmi3-word-pop .tasmi3-pop-close {
  align-self: flex-start;
  padding: 6px 14px;
  border: 1px solid rgba(212, 175, 55, 0.35);
  border-radius: 10px;
  background: transparent;
  color: #e4d3a1;
  font-size: 13px;
}
/* The ayah selection is drawn as an overlay box, never as a class on the
   words themselves: the frame then reads as one continuous rectangle around a
   whole ayah (or a run of ayahs) instead of a per-word highlight. */
#selection-layer,
#recitation-layer,
#recitation-word-layer,
#highlight-layer,
#topic-band-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 6;
}
.selection-box,
.recitation-box {
  position: absolute;
  border-radius: 10px;
}
.selection-box {
  border: 1.5px solid ${isDark ? 'rgba(122, 180, 235, 0.82)' : 'rgba(41, 98, 158, 0.62)'};
  background: ${isDark ? 'rgba(122, 180, 235, 0.10)' : 'rgba(41, 98, 158, 0.06)'};
}
#topic-band-layer { z-index: 0; }
#highlight-layer { z-index: 0; }
.ayah-highlight-box {
  position: absolute;
  border-radius: 3px;
  background: var(--ayah-highlight-color);
}
/* One band per thematic section on the page, each its own colour, so the run of
   ayahs that belong together reads as one block at a glance. */
.topic-band-box {
  position: absolute;
  border-radius: 4px;
  background: var(--topic-band-color);
}
/* The reciting ayah is only tinted, never framed: a second outline around it
   competed with the box travelling over the word, so the reader now just sees
   which ayah is sounding through a very light wash behind its words. */
.recitation-box {
  border: 0;
  /* Soft blue glow in the same family as the word box, fading in on each new
     ayah, so the light seems to move from ayah to ayah. Opacity-only animation
     keeps it light on old phones. */
  background: ${isDark ? 'rgba(122, 180, 235, 0.18)' : 'rgba(41, 98, 158, 0.16)'};
  box-shadow: 0 0 14px ${isDark ? 'rgba(122, 180, 235, 0.24)' : 'rgba(41, 98, 158, 0.22)'};
  animation: recitation-glow-in 420ms ease-out;
}
@keyframes recitation-glow-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
/* The word being recited. It is one persistent box whose geometry is updated
   in place, so the browser can ease it from word to word instead of showing a
   box that blinks on and off at each new word. */
.recitation-word-box {
  position: absolute;
  /* A soft capsule with no outline: the mark reads as light falling on the
     word rather than a rectangle drawn around it. */
  border-radius: 999px;
  background: ${isDark ? 'rgba(122, 180, 235, 0.5)' : 'rgba(41, 98, 158, 0.32)'};
  box-shadow: 0 2px 12px ${isDark ? 'rgba(122, 180, 235, 0.36)' : 'rgba(41, 98, 158, 0.3)'};
  opacity: 0;
  transition:
    left 130ms ease,
    top 130ms ease,
    width 130ms ease,
    height 130ms ease,
    opacity 170ms ease;
}
.hl-bg {
  border-radius: 4px;
  background-color: var(--hl-bg);
}
.hl-marker {
  position: relative;
  isolation: isolate;
}
.hl-marker::before {
  content: '';
  position: absolute;
  inset: -1px -2px;
  border-radius: 3px;
  background: var(--hl-marker-color);
  z-index: -1;
  opacity: 0.92;
  filter: blur(0.5px);
}
.page-footer {
  display: flex;
  flex: 0 0 18px;
  align-items: center;
  justify-content: center;
  position: relative;
  z-index: 1;
  padding-top: 1px;
  border-top: 1px solid ${isDark ? 'rgba(138, 112, 61, 0.22)' : 'rgba(197, 163, 99, 0.3)'};
  margin-top: 1px;
}
.page-number-ornament {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.page-num-bracket {
  color: ${isDark ? '#8a703d' : '#c5a363'};
}
.page-number {
  color: ${isDark ? '#c5b690' : '#6f582e'};
  font: 600 12px "Noto Naskh Arabic", "Amiri", "Traditional Arabic", sans-serif;
  min-width: 20px;
  text-align: center;
}
</style>
</head>
<body class="${tasmi3Active ? 'tasmi3-hidden-page' : ''}">
<svg width="0" height="0" style="position:absolute" aria-hidden="true">${nameArtSymbols}</svg>
<main class="page" aria-label="صفحة المصحف">
  <header class="page-header">
    <span class="header-label" id="header-surah-label">${surahHeaderLabel}</span>
    <span class="header-ornament" aria-hidden="true"></span>
    <span class="header-label" id="header-juz-label">${juzHeaderLabel}</span>
  </header>
  <section class="lines" id="mushaf-lines">${linesHtml}<div id="topic-band-layer"></div><div id="highlight-layer"></div><div id="selection-layer"></div><div id="recitation-layer"></div><div id="recitation-word-layer"></div></section>
  <footer class="page-footer">
    <div class="page-number-ornament">
      <span class="page-num-bracket" aria-hidden="true"></span>
      <span class="page-number" id="page-number">${pageNumberString}</span>
      <span class="page-num-bracket" aria-hidden="true"></span>
    </div>
  </footer>
</main>
<script>
const linesElement = document.getElementById("mushaf-lines");
const pageElement = document.querySelector(".page");

document.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("selectstart", (event) => event.preventDefault());

const SELECTION_BOX_PADDING = 2;

/** Smallest rectangle that contains every given element, in viewport pixels. */
function unionRect(elements) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  elements.forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    if (rect.left < left) left = rect.left;
    if (rect.top < top) top = rect.top;
    if (rect.right > right) right = rect.right;
    if (rect.bottom > bottom) bottom = rect.bottom;
  });
  if (!Number.isFinite(left) || right <= left || bottom <= top) return null;
  return { left: left, top: top, width: right - left, height: bottom - top };
}

/**
 * Ids of the elements currently selected, kept so the frames can be redrawn
 * whenever the page is re-fitted (font load, rotation, split screen).
 */
let selectedIds = [];

/**
 * True while a recitation is running. The reader's own frames are then held
 * back so the only box on the page is the one travelling with the reciting
 * ayah, which is what makes the recitation readable without any chrome.
 */
let recitationFocus = false;

/**
 * Frames to draw for a set of ayah ids, one rectangle per printed line.
 *
 * The words of one ayah are grouped by the line they were printed on, so an
 * ayah that runs over more than one line is boxed line by line. A single
 * rectangle around the whole ayah would be tall enough to swallow the ayahs
 * printed beside it on the lines it crosses.
 */
function ayahFrameRects(ids) {
  const byLine = new Map();
  for (const id of ids) {
    const element = document.getElementById(id);
    if (!element || !element.classList.contains("ayah-marker")) continue;
    const members = document.querySelectorAll(
      '[data-surah="' + element.dataset.surah + '"][data-ayah="' + element.dataset.ayah + '"]',
    );
    members.forEach((member) => {
      const line = member.closest(".line");
      if (!line) return;
      if (!byLine.has(line)) byLine.set(line, []);
      byLine.get(line).push(member);
    });
  }
  const rects = [];
  for (const members of byLine.values()) {
    const rect = unionRect(members);
    if (rect) rects.push(rect);
  }
  return rects;
}

/** Paints the given rectangles onto an overlay layer, replacing its content. */
function renderFrameBoxes(layer, rects, className) {
  if (!layer) return;
  layer.innerHTML = "";
  if (rects.length === 0) return;
  const layerRect = layer.getBoundingClientRect();
  for (const rect of rects) {
    const box = document.createElement("div");
    box.className = className;
    box.style.left = rect.left - layerRect.left - SELECTION_BOX_PADDING + "px";
    box.style.top = rect.top - layerRect.top - SELECTION_BOX_PADDING + "px";
    box.style.width = rect.width + SELECTION_BOX_PADDING * 2 + "px";
    box.style.height = rect.height + SELECTION_BOX_PADDING * 2 + "px";
    layer.appendChild(box);
  }
}

function renderAyahHighlightBoxes(entries) {
  const layer = document.getElementById("highlight-layer");
  if (!layer) return;
  layer.innerHTML = "";
  const layerRect = layer.getBoundingClientRect();
  for (const entry of entries) {
    for (const rect of ayahFrameRects([entry.id])) {
      const box = document.createElement("div");
      box.className = "ayah-highlight-box";
      box.style.setProperty("--ayah-highlight-color", entry.color);
      box.style.left = rect.left - layerRect.left + "px";
      box.style.top = rect.top - layerRect.top + "px";
      box.style.width = rect.width + "px";
      box.style.height = rect.height + "px";
      layer.appendChild(box);
    }
  }
}

/**
 * Applies the current selection to the page.
 *
 * A word keeps an inline outline. An ayah — or a run of ayahs — is drawn as a
 * frame on the overlay layer instead of outlining every word, so the selection
 * reads as a box around the ayah rather than a highlight smeared over its text.
 */
function selectMushafElements(ids) {
  selectedIds = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  document.querySelectorAll(".selected").forEach((element) => {
    element.classList.remove("selected");
  });
  const ayahIds = [];
  // While the recitation runs the selection is kept but never painted: the
  // page shows the reciting ayah's frame alone, so nothing competes with it.
  if (!recitationFocus) {
    for (const id of selectedIds) {
      const element = document.getElementById(id);
      if (!element) continue;
      if (element.classList.contains("ayah-marker")) {
        ayahIds.push(id);
      } else {
        element.classList.add("selected");
      }
    }
  }
  renderFrameBoxes(
    document.getElementById("selection-layer"),
    recitationFocus ? [] : ayahFrameRects(ayahIds),
    "selection-box",
  );
}
window.selectMushafElements = selectMushafElements;

/** Turns the recitation focus on or off and repaints the frames accordingly. */
function setRecitationFocus(value) {
  recitationFocus = value === true;
  selectMushafElements(selectedIds);
}
window.setRecitationFocus = setRecitationFocus;

/**
 * Frame for the ayah being recited right now, drawn on its own layer so it is
 * kept apart from the reader's selection and never opens the word/ayah tools.
 */
let recitationAyahId = null;

function selectRecitationAyah(id) {
  recitationAyahId = typeof id === "string" ? id : null;
  const rects = recitationAyahId ? ayahFrameRects([recitationAyahId]) : [];
  renderFrameBoxes(
    document.getElementById("recitation-layer"),
    rects,
    "recitation-box",
  );
  // Only part of the page is on screen when it is scrolled, so the verse being
  // recited is brought into view instead of being followed off the screen.
  if (SCROLL_MODE && rects.length > 0) {
    const top = Math.min(...rects.map((rect) => rect.top));
    const bottom = Math.max(...rects.map((rect) => rect.top + rect.height));
    const margin = 24;
    if (top < margin || bottom > window.innerHeight - margin) {
      window.scrollTo({
        top: Math.max(0, window.scrollY + top - window.innerHeight * 0.3),
        behavior: "smooth",
      });
    }
  }
}
window.selectRecitationAyah = selectRecitationAyah;

/**
 * Word being recited right now, painted as one persistent box.
 *
 * The box is created once and then moved by updating its geometry, so its CSS
 * transition can carry it from one word to the next instead of drawing a fresh
 * element that would appear already in place.
 */
let recitationWordId = null;

function selectRecitationWord(id) {
  recitationWordId = typeof id === "string" ? id : null;
  const layer = document.getElementById("recitation-word-layer");
  if (!layer) return;
  let box = layer.firstElementChild;
  if (!box) {
    box = document.createElement("div");
    box.className = "recitation-word-box";
    layer.appendChild(box);
  }
  const element = recitationWordId ? document.getElementById(recitationWordId) : null;
  if (!element) {
    box.style.opacity = "0";
    return;
  }
  const rect = element.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  box.style.left = rect.left - layerRect.left - SELECTION_BOX_PADDING + "px";
  box.style.top = rect.top - layerRect.top - SELECTION_BOX_PADDING + "px";
  box.style.width = rect.width + SELECTION_BOX_PADDING * 2 + "px";
  box.style.height = rect.height + SELECTION_BOX_PADDING * 2 + "px";
  box.style.opacity = "1";
}
window.selectRecitationWord = selectRecitationWord;

function setTasmi3Hidden(ids) {
  const hidden = new Set(Array.isArray(ids) ? ids : []);
  document.body.classList.toggle("tasmi3-hidden-page", hidden.has("*"));
  document.querySelectorAll("[data-surah][data-ayah]").forEach((element) => {
    const id = "ayah-" + element.dataset.surah + "-" + element.dataset.ayah;
    element.classList.toggle("tasmi3-hidden", hidden.has(id));
  });
}
window.setTasmi3Hidden = setTasmi3Hidden;

/** Reveals heard words and marks completed-take feedback on its Mushaf words. */
let tasmi3Reveal = null;

function setTasmi3Reveal(reveals) {
  tasmi3Reveal = Array.isArray(reveals) ? reveals : null;
  document.querySelectorAll(".word.tasmi3-revealed").forEach((element) => {
    element.classList.remove("tasmi3-revealed");
  });
  document.querySelectorAll(".word.tasmi3-flagged, .word.tasmi3-reviewed").forEach((element) => {
    element.classList.remove("tasmi3-flagged");
    element.classList.remove("tasmi3-reviewed");
    const originalLabel = element.getAttribute("data-tasmi3-original-label");
    if (originalLabel !== null) {
      element.setAttribute("aria-label", originalLabel);
      element.removeAttribute("data-tasmi3-original-label");
    }
    element.removeAttribute("title");
    element.removeAttribute("data-tasmi3-expected");
    element.removeAttribute("data-tasmi3-heard");
    element.removeAttribute("data-tasmi3-expected-count");
    element.removeAttribute("data-tasmi3-heard-count");
    element.removeAttribute("data-tasmi3-detail");
  });
  hideTasmi3WordPop();
  if (!tasmi3Reveal) return;
  for (const reveal of tasmi3Reveal) {
    if (!reveal || typeof reveal.ayahId !== "string") continue;
    const upTo = Number.isFinite(reveal.upTo) ? Math.max(0, Math.floor(reveal.upTo)) : 0;
    const parts = String(reveal.ayahId).split("-");
    if (parts.length < 3) continue;
    const words = document.querySelectorAll(
      '.word[data-surah="' + parts[1] + '"][data-ayah="' + parts[2] + '"]',
    );
    for (let index = 0; index < words.length && index < upTo; index++) {
      words[index].classList.add("tasmi3-revealed");
    }
    for (const review of Array.isArray(reveal.wordReviews) ? reveal.wordReviews : []) {
      if (!review || typeof review !== "object" || typeof review.flagged !== "boolean") continue;
      const index = Number.isInteger(review.index) ? review.index : -1;
      const element = words[index];
      const reasons = Array.isArray(review.reasons)
        ? review.reasons.filter((reason) => typeof reason === "string")
        : [];
      if (!element) continue;
      const state = review.state === "plain" ? "plain" : review.flagged ? "wrong" : "ok";
      if (state === "plain") continue;
      const status = review.flagged
        ? "موضع محتمل للمراجعة" + (reasons.length ? ": " + reasons.join("، ") : "")
        : "لم يرصد المحرك اختلافًا محتملًا";
      element.classList.add(review.flagged ? "tasmi3-flagged" : "tasmi3-reviewed");
      const originalLabel = element.getAttribute("aria-label") || "";
      element.setAttribute("data-tasmi3-original-label", originalLabel);
      element.setAttribute("title", status);
      if (review.flagged) {
        if (typeof review.expected === "string") {
          element.setAttribute("data-tasmi3-expected", review.expected);
        }
        if (typeof review.heard === "string") {
          element.setAttribute("data-tasmi3-heard", review.heard);
        }
        if (Number.isInteger(review.expectedCount)) {
          element.setAttribute("data-tasmi3-expected-count", String(review.expectedCount));
        }
        if (Number.isInteger(review.heardCount)) {
          element.setAttribute("data-tasmi3-heard-count", String(review.heardCount));
        }
        if (typeof review.detail === "string") {
          element.setAttribute("data-tasmi3-detail", review.detail);
        }
      }
      element.setAttribute(
        "aria-label",
        originalLabel + "، " + status,
      );
    }
  }
}
window.setTasmi3Reveal = setTasmi3Reveal;

/**
 * The word he tapped, beside what the model heard him say for it.
 *
 * A red word is the one thing a take asks him to look at, so the card answers
 * the only two questions it can: which word it is, and what reached the model in
 * its place. It reads nothing but the attributes the take already set, and it
 * writes them with textContent, never as markup.
 */
const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

/** A count in the app's own digits. */
function arabicNumber(value) {
  return String(value)
    .split("")
    .map((digit) => ARABIC_DIGITS[Number(digit)] ?? digit)
    .join("");
}

/** "أربعة أحرف", "حرفين", "حرف" — the shape the count takes in Arabic. */
function lettersWord(count, accusative) {
  if (count === 1) return accusative ? "حرفًا واحدًا" : "حرف";
  if (count === 2) return "حرفين";
  if (count <= 10) return arabicNumber(count) + " أحرف";
  return arabicNumber(count) + " حرفًا";
}

/**
 * How much of the word reached the model, in one line he can act on: how many
 * of the word's sounds it heard, out of how many. A word it heard nothing of
 * says so plainly instead of showing an empty string.
 */
function howMuchWasHeard(heardCount, expectedCount) {
  if (!heardCount) return "لم يسمع من هذه الكلمة شيئًا";
  if (!expectedCount) return "سمع " + lettersWord(heardCount, true);
  return "سمع " + lettersWord(heardCount, true) + " من " + lettersWord(expectedCount, false);
}

/**
 * The detailed card for a red word: the correct word, its letters, what the
 * model heard for them in order (green where it matched, red where it did not),
 * and one line that says only what was heard in place of what. It claims no
 * cause: the model compares consonant sounds, so a missing or shifted sound is
 * reported as what was heard, never as why. Returns false when the detail is
 * not usable, so the plain card shows instead.
 */
function fillTasmi3Detail(pop, expected, raw, glyphs) {
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    return false;
  }
  if (!data || !Array.isArray(data.e) || !Array.isArray(data.h) || !data.n) return false;
  const add = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    pop.appendChild(node);
    return node;
  };
  const boxes = (items, classOf) => {
    const wrap = document.createElement("div");
    wrap.className = "tasmi3-pop-boxes";
    for (const item of items) {
      const box = document.createElement("span");
      box.className = "tasmi3-pop-box " + classOf(item);
      box.textContent = Array.isArray(item) ? item[0] : item;
      wrap.appendChild(box);
    }
    pop.appendChild(wrap);
  };
  add("div", "tasmi3-pop-label", "الصواب");
  // The word is drawn with the page's own font from the word button's own glyph
  // code, exactly as the page draws it. The Uthmani text in a system font loses
  // marks the system font has no glyph for (tofu), so it is only the fallback.
  const glyphText = String(glyphs || "").trim();
  const wordNode = add("div", "tasmi3-pop-word" + (glyphText ? " qcf" : ""), glyphText || expected);
  if (glyphText) wordNode.setAttribute("aria-label", expected);
  add("div", "tasmi3-pop-label", "حروف المطابقة");
  boxes(data.e, () => "exp");
  add("div", "tasmi3-pop-label", "ما سمعه التطبيق");
  boxes(data.h, (item) => (item[1] === 1 ? "ok" : "no"));
  let matchedKinds = 0;
  let substitutions = [];
  let extras = [];
  for (const item of data.h) {
    if (item[1] === 1) matchedKinds += 1;
    else if (item[1] === 2) substitutions.push(item);
    else extras.push(item);
  }
  const percent = Math.round((data.m * 100) / data.n);
  const parts = ["تطابق " + arabicNumber(data.m) + " من " + lettersWord(data.n, false) + " (" + arabicNumber(percent) + "٪)."];
  for (const item of substitutions) {
    parts.push("سُمع «" + item[0] + "» مكان «" + item[2] + "».");
  }
  for (const item of extras) {
    parts.push("سُمع «" + item[0] + "» زائدًا قبل «" + item[2] + "».");
  }
  const missing = data.n - matchedKinds - substitutions.length;
  if (missing > 0) {
    parts.push(missing === 1 ? "ولم يُسمع حرف واحد." : "ولم يُسمع " + arabicNumber(missing) + " من الحروف.");
  }
  add("div", "tasmi3-pop-issue", parts.join(" "));
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tasmi3-pop-close";
  close.textContent = "إغلاق";
  close.addEventListener("click", (event) => {
    event.stopPropagation();
    hideTasmi3WordPop();
  });
  pop.appendChild(close);
  return true;
}

// Words the Shuba mushaf writes with different letters answer a tap with both
// readings, in a small card next to the word. The page owns the card, so the
// reader closes it by tapping anywhere on the page, like the word tools.
let shubaDiffTapped = null;

// The listen button's three faces. The spinner is drawn only while the sound
// opens, so a reader on a slow connection sees that the press landed.
const CARD_LISTEN_ICONS = {
  idle: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>',
  loading: '<svg class="shuba-diff-spin" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 4a8 8 0 1 1-8 8"/></svg>',
  playing: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
};
// What the host last reported about the word being heard. The key carries the
// reading, so the two buttons of one card are never lit at the same time.
let cardWordAudio = { key: null, phase: "idle" };

function cardListenButton(reading) {
  return (
    '<button type="button" class="card-word-listen" data-reading="' + reading +
    '" data-state="idle">' + CARD_LISTEN_ICONS.idle + "</button>"
  );
}

function paintCardListen() {
  const pop = document.getElementById("shuba-diff-pop");
  if (!pop) return;
  const word = pop.dataset.key || "";
  const buttons = pop.querySelectorAll(".card-word-listen");
  for (let index = 0; index < buttons.length; index += 1) {
    const button = buttons[index];
    const reading = button.dataset.reading === "hafs" ? "hafs" : "shuba";
    const key = word ? reading + ":" + word : "";
    const phase = key && cardWordAudio.key === key ? cardWordAudio.phase : "idle";
    button.dataset.state = phase;
    button.innerHTML = CARD_LISTEN_ICONS[phase] || CARD_LISTEN_ICONS.idle;
    button.setAttribute(
      "aria-label",
      phase === "playing"
        ? "\u0625\u064a\u0642\u0627\u0641"
        : phase === "loading"
          ? "\u062c\u0627\u0631 \u062a\u062d\u0636\u064a\u0631 \u0627\u0644\u0635\u0648\u062a"
          : "\u0627\u0633\u062a\u0645\u0627\u0639 \u0644\u0643\u0644\u0645\u0629 " +
            (reading === "hafs" ? "\u062d\u0641\u0635" : "\u0634\u0639\u0628\u0629"),
    );
  }
}

// The host owns the sound: it knows when the word ends, when another sound
// starts, and whether the file is still opening.
window.setCardWordAudio = function (value) {
  cardWordAudio =
    value && typeof value === "object"
      ? { key: value.key || null, phase: value.phase || "idle" }
      : { key: null, phase: "idle" };
  paintCardListen();
};

function hideShubaDiffPop() {
  const pop = document.getElementById("shuba-diff-pop");
  if (pop) {
    // Closing the card ends its word too: the reader dismissed what he was
    // looking at, and a word playing from a card that is gone is a sound with
    // nothing on screen to explain it.
    if (
      !pop.hidden &&
      pop.dataset.key &&
      cardWordAudio.key &&
      cardWordAudio.key.slice(-pop.dataset.key.length - 1) === ":" + pop.dataset.key
    ) {
      cardWordAudio = { key: null, phase: "idle" };
      postPageMessage({ type: "card-word-audio-stop" });
    }
    pop.hidden = true;
  }
  if (shubaDiffTapped) shubaDiffTapped.classList.remove("shuba-diff-active");
  shubaDiffTapped = null;
}

function shubaDiffText(value) {
  // The dataset marks its sukun with U+06E1 and stretches a hamza seat with a
  // tatweel; neither belongs in a line of ordinary text.
  return (value || "").replace(/\u0640/g, "").replace(/\u06E1/g, "\u0652");
}

function showShubaDiffPop(element) {
  if (shubaDiffTapped === element) {
    hideShubaDiffPop();
    return;
  }
  let pop = document.getElementById("shuba-diff-pop");
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "shuba-diff-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "\u0627\u0644\u0627\u062e\u062a\u0644\u0627\u0641 \u0645\u0639 \u0631\u0648\u0627\u064a\u0629 \u0634\u0639\u0628\u0629");
    pop.innerHTML =
      '<div class="shuba-diff-title">\u0627\u0644\u0627\u062e\u062a\u0644\u0627\u0641 \u0645\u0639 \u0631\u0648\u0627\u064a\u0629 \u0634\u0639\u0628\u0629</div>' +
      '<div class="shuba-diff-kind" data-kind="kind"></div>' +
      '<div class="shuba-diff-row"><span class="shuba-diff-tag">\u062d\u0641\u0635</span><span class="shuba-diff-text" data-reading="hafs"></span>' +
      cardListenButton("hafs") +
      '</div>' +
      '<div class="shuba-diff-row"><span class="shuba-diff-tag shuba">\u0634\u0639\u0628\u0629</span><span class="shuba-diff-text" data-reading="shuba"></span>' +
      cardListenButton("shuba") +
      '</div>';
    document.body.appendChild(pop);
  }
  if (shubaDiffTapped) shubaDiffTapped.classList.remove("shuba-diff-active");
  shubaDiffTapped = element;
  element.classList.add("shuba-diff-active");
  // The card carries the word it belongs to, so the listen buttons and the host
  // name the same word without a second lookup. A sound started from another
  // word ends here: the card in front of the reader is a different word now.
  const nextWord = element.dataset.surah + ":" + element.dataset.ayah + ":" + element.dataset.pos;
  if (pop.dataset.key && pop.dataset.key !== nextWord && cardWordAudio.key) {
    cardWordAudio = { key: null, phase: "idle" };
    postPageMessage({ type: "card-word-audio-stop" });
  }
  pop.dataset.key = nextWord;
  pop.querySelector('.shuba-diff-text[data-reading="hafs"]').textContent = shubaDiffText(
    element.dataset.hafs,
  );
  pop.querySelector('.shuba-diff-text[data-reading="shuba"]').textContent = shubaDiffText(
    element.dataset.shuba,
  );
  pop.querySelector('[data-kind="kind"]').textContent = element.dataset.shubaKind || "";
  pop.hidden = false;
  const rect = element.getBoundingClientRect();
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  const left = Math.min(
    Math.max(rect.left + rect.width / 2 - width / 2, 8),
    window.innerWidth - width - 8,
  );
  const below = rect.bottom + height + 16 < window.innerHeight;
  pop.style.left = left + "px";
  pop.style.top = Math.max(8, below ? rect.bottom + 10 : rect.top - height - 10) + "px";
  paintCardListen();
}

// The Shuba font is named by the document itself (see shubaDiffFontRules): the
// card never asks the page for it, so a page turn cannot lose it.
window.setShubaDiff = function (on) {
  document.body.classList.toggle("shuba-diff-on", !!on);
  if (!on) hideShubaDiffPop();
};

function hideTasmi3WordPop() {
  const pop = document.getElementById("tasmi3-word-pop");
  if (pop) pop.hidden = true;
}

function showTasmi3WordPop(element) {
  let pop = document.getElementById("tasmi3-word-pop");
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "tasmi3-word-pop";
    pop.setAttribute("role", "dialog");
    document.body.appendChild(pop);
  }
  // The button's own text is the page font's glyph code, not letters: it only
  // looks like a word inside the mushaf font, and anywhere else it renders as a
  // fragment. The word is read from the button's aria-label instead, which is the
  // mushaf's own Uthmani text with its vowels.
  const label =
    element.getAttribute("data-tasmi3-original-label") ||
    element.getAttribute("aria-label") ||
    "";
  const expected =
    label.split("،")[0].trim() || element.getAttribute("data-tasmi3-expected") || "";
  const heard = element.getAttribute("data-tasmi3-heard") || "";
  const heardCount = Number(element.getAttribute("data-tasmi3-heard-count") || heard.length || 0);
  const expectedCount = Number(element.getAttribute("data-tasmi3-expected-count") || 0);
  pop.textContent = "";
  const detailRaw = element.getAttribute("data-tasmi3-detail");
  if (detailRaw && fillTasmi3Detail(pop, expected, detailRaw, element.textContent || "")) {
    pop.hidden = false;
    return;
  }
  const row = (label, value, kind) => {
    const line = document.createElement("div");
    line.className = "tasmi3-pop-row " + kind;
    const name = document.createElement("span");
    name.className = "tasmi3-pop-label";
    name.textContent = label;
    const text = document.createElement("span");
    text.className = "tasmi3-pop-value";
    text.textContent = value;
    line.appendChild(name);
    line.appendChild(text);
    pop.appendChild(line);
  };
  row("الكلمة", expected, "expected");
  row("الحروف", howMuchWasHeard(heardCount, expectedCount), "count");
  if (heardCount > 0) row("ما سمعه التطبيق", heard, "heard");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tasmi3-pop-close";
  close.textContent = "إغلاق";
  close.addEventListener("click", (event) => {
    event.stopPropagation();
    hideTasmi3WordPop();
  });
  pop.appendChild(close);
  pop.hidden = false;
}

/**
 * Applies saved highlights without touching the document markup.
 *
 * Highlights live outside the generated HTML so that a pre-rendered neighbour
 * page keeps the exact same document when it becomes the current page. Baking
 * them into the HTML forced a WebView reload on every transition and on every
 * highlight change, which is what caused the visible flash.
 */
/** Last entries applied, so a re-fit can redraw the boxes at the new metrics. */
let lastHighlightEntries = null;

function applyMushafHighlights(entries) {
  lastHighlightEntries = entries && typeof entries === "object" ? entries : null;
  document.querySelectorAll(".hl-bg, .hl-marker").forEach((element) => {
    element.classList.remove("hl-bg", "hl-marker");
    element.style.removeProperty("--hl-bg");
    element.style.removeProperty("--hl-marker-color");
  });
  if (!entries || typeof entries !== "object") {
    renderAyahHighlightBoxes([]);
    return;
  }
  const ayahHighlights = [];
  for (const id of Object.keys(entries)) {
    const element = document.getElementById(id);
    if (!element) continue;
    const entry = entries[id];
    if (!entry) continue;
    if (entry.bg) {
      element.classList.add("hl-bg");
      element.style.setProperty("--hl-bg", entry.bg);
    }
    if (entry.marker) {
      element.classList.add("hl-marker");
      element.style.setProperty("--hl-marker-color", entry.marker);
    }
    if (entry.ayahBg && element.classList.contains("ayah-marker")) {
      ayahHighlights.push({ id: id, color: entry.ayahBg });
    }
  }
  renderAyahHighlightBoxes(ayahHighlights);
}
window.applyMushafHighlights = applyMushafHighlights;

/**
 * Coloured bands grouping the ayahs of the page by thematic section.
 *
 * Kept on their own layer and applied as an overlay, exactly like the saved
 * highlights: the page document never changes, so a neighbour page stays
 * byte-identical when the bands are turned on or off.
 */
let topicBands = [];

function renderTopicBandBoxes(bands) {
  const layer = document.getElementById("topic-band-layer");
  if (!layer) return;
  layer.innerHTML = "";
  const layerRect = layer.getBoundingClientRect();
  for (const band of bands) {
    if (!band || !Array.isArray(band.ayahIds)) continue;
    for (const rect of ayahFrameRects(band.ayahIds)) {
      const box = document.createElement("div");
      box.className = "topic-band-box";
      box.style.setProperty("--topic-band-color", band.color);
      box.style.left = rect.left - layerRect.left + "px";
      box.style.top = rect.top - layerRect.top + "px";
      box.style.width = rect.width + "px";
      box.style.height = rect.height + "px";
      layer.appendChild(box);
    }
  }
}

function applyTopicBands(bands) {
  topicBands = Array.isArray(bands) ? bands : [];
  renderTopicBandBoxes(topicBands);
}
window.applyTopicBands = applyTopicBands;

function postPageMessage(message) {
  if (window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  } else {
    window.parent.postMessage({ source: "mushaf-page", message: message }, "*");
  }
}

/**
 * Share of the text column a line has to cover before it is spread over the
 * full column. Lines below it are genuinely short in the print.
 */
const LINE_JUSTIFY_MIN_RATIO = 0.6;

/**
 * Ink height of the tallest line at a font size, measured from the page font
 * itself, or null when it cannot be measured.
 *
 * The family is named outright: only the words carry it, while a line and its
 * inner span inherit the document default, so measuring through them weighed
 * the page's glyphs in a font that never draws them and came back far too
 * short — rows sized from it let one line's vowels paint over the next.
 */
function measureTallestLineInk(rows, size) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.font = size + 'px "QcfTajweedPage"';
  let tallest = 0;
  for (const row of rows) {
    const inner = row.querySelector(".line-inner");
    const text = inner ? (inner.textContent || "").trim() : "";
    if (!text) continue;
    const metrics = context.measureText(text);
    const ink =
      (metrics.actualBoundingBoxAscent || 0) + (metrics.actualBoundingBoxDescent || 0);
    if (ink > tallest) tallest = ink;
  }
  return tallest > 0 ? tallest : null;
}

/**
 * Fits the page text to the box it was laid out in, from that box alone.
 *
 * The per-page QCF font is calibrated so that a Mushaf line fills the text
 * column at one specific size, so the page is scaled by the ratio between the
 * widest line and its column instead of only being shrunk when it overflows.
 * Only the text rows are measured: the surah title and the basmala are their
 * own rows with their own fonts, and letting one of them drive the ratio would
 * shrink every text line below the column for the whole page.
 *
 * Upright, the rows divide the height the screen leaves, so the font is also
 * capped to what a row can hold: the tallest line's ink plus air. On a short
 * screen that cap is what shrinks the text instead of letting the lines
 * touch. Sideways there is no such cap — the row is derived from the font
 * (fitRowHeight) and the page scrolls — because capping the font by a row
 * height left over from the previous shape fed each fit into the next and
 * squeezed the page a little more every time it was re-laid out.
 *
 * This mirrors computeMushafPageLayout in mushaf-page-markup.ts, whose
 * constants are interpolated here; keep the two in step.
 */
function fitMushafText() {
  if (!linesElement || !pageElement) return;
  linesElement.style.removeProperty("--quran-rendered-font-size");
  // A row height fitted to a previous shape must not survive into this one:
  // sideways it would size the new page's rows, and if the new measurement
  // failed it would stay, squeezing a larger font into the old rows.
  linesElement.style.removeProperty("--mushaf-row-height");
  const rows = [...linesElement.querySelectorAll(".line")];
  for (const row of rows) row.classList.remove("is-justified");
  const inners = rows.map((row) => row.querySelector(".line-inner")).filter(Boolean);
  if (inners.length === 0) return;

  const firstRow = inners[0].parentElement;
  if (!firstRow) return;
  const baseFontSize = Number.parseFloat(getComputedStyle(inners[0]).fontSize);
  if (!Number.isFinite(baseFontSize) || baseFontSize <= 0) return;

  let widest = 0;
  let available = 0;
  for (const inner of inners) {
    const row = inner.parentElement;
    if (!row) continue;
    const rowWidth = row.clientWidth;
    if (rowWidth <= 0) continue;
    if (inner.scrollWidth > widest) {
      widest = inner.scrollWidth;
      available = rowWidth;
    }
  }
  if (widest <= 0 || available <= 0) return;

  const pageWidth = pageElement.clientWidth;
  const caps = [
    baseFontSize * ((available - 1) / widest),
    pageWidth > 0 ? pageWidth * ${MUSHAF_MAX_FONT_WIDTH_RATIO} : Number.POSITIVE_INFINITY,
  ];
  if (!SCROLL_MODE) {
    const rowHeight = firstRow.clientHeight;
    if (rowHeight > 0) {
      const ink = measureTallestLineInk(rows, baseFontSize);
      const inkRatio = ink === null ? ${MUSHAF_FALLBACK_INK_RATIO} : ink / baseFontSize;
      caps.push(
        rowHeight * ${MUSHAF_MAX_FONT_ROW_RATIO},
        rowHeight / (inkRatio * ${MUSHAF_LINE_AIR_RATIO}),
      );
    }
  }
  const target = Math.min(...caps);
  if (Number.isFinite(target) && target > 0) {
    // Always written, with no floor under it: a size left to the stylesheet
    // is a size computed from the box the page had before the turn, and a
    // floor would push the font back over its row on the shortest screens.
    linesElement.style.setProperty("--quran-rendered-font-size", target + "px");
  }

  // Runs last: the line widths are read back at the size the page finally uses.
  justifyMushafLines(rows);
  fitOpeningBasmala();
}

/**
 * Row height for the scrolled (sideways) page, measured from the page itself.
 *
 * A row has to hold the tallest line's ink, not its font size: the QCF page
 * font draws its vowels above and below the letters, so its own line box is
 * shorter than what the reader sees and lines laid out on it touch. The ink
 * height of the tallest line is measured from the loaded font, and the row is
 * given a little air above and below it. The row also never drops below the
 * safe multiple of the font size, and when the ink cannot be measured it
 * falls back to a generous multiple instead of keeping a previous shape's row.
 */
function fitRowHeight() {
  if (!SCROLL_MODE || !linesElement) return;
  const rows = [...linesElement.querySelectorAll(".line")];
  const firstInner = rows[0] ? rows[0].querySelector(".line-inner") : null;
  if (!firstInner) return;
  const size = Number.parseFloat(getComputedStyle(firstInner).fontSize);
  if (!Number.isFinite(size) || size <= 0) return;
  const ink = measureTallestLineInk(rows, size);
  const rowHeight =
    ink === null
      ? size * ${MUSHAF_FALLBACK_ROW_FONT_RATIO}
      : Math.max(size * ${MUSHAF_SAFE_ROW_FONT_RATIO}, ink * ${MUSHAF_LINE_AIR_RATIO});
  linesElement.style.setProperty("--mushaf-row-height", Math.ceil(rowHeight) + "px");
}

/**
 * Spreads every line that already covers most of the column over the full
 * column width.
 *
 * The glyphs of a printed Mushaf line are calibrated to end exactly on the
 * column edge, so a line is only justified when its own width is close to the
 * column: the extra space stays inside the word gaps and no line is stretched
 * into a shape the print never had.
 */
function justifyMushafLines(rows) {
  for (const row of rows) {
    const inner = row.querySelector(".line-inner");
    if (!inner) continue;
    const columnWidth = row.clientWidth;
    if (columnWidth <= 0) continue;
    if (inner.scrollWidth >= columnWidth * LINE_JUSTIFY_MIN_RATIO) {
      row.classList.add("is-justified");
    }
  }
}

/**
 * Keeps the opening basmala inside its column and its row on its own.
 *
 * It is drawn with a different font than the page text and is not a Mushaf
 * line, so it is fitted separately instead of being allowed to shrink the whole
 * page.
 */
function fitOpeningBasmala() {
  const basmala = linesElement.querySelector(".opening-basmala");
  if (!basmala) return;
  basmala.style.removeProperty("font-size");
  const inner = basmala.querySelector(".line-inner");
  if (!inner) return;
  const columnWidth = basmala.clientWidth;
  const naturalWidth = inner.scrollWidth;
  const size = Number.parseFloat(getComputedStyle(basmala).fontSize);
  if (!Number.isFinite(size) || size <= 0) return;
  let target = size;
  if (columnWidth > 0 && naturalWidth > columnWidth) {
    target = Math.min(target, size * ((columnWidth - 1) / naturalWidth));
  }
  // Its row is one printed row tall, and the basmala is set larger than the
  // text, so on a short screen it is capped to the row instead of spilling
  // its ink over the title above and the first line below. No floor: a floor
  // would undo the cap exactly where the screen is shortest.
  const rowHeight = basmala.clientHeight;
  if (rowHeight > 0) {
    target = Math.min(target, rowHeight * 0.98);
  }
  if (target < size) {
    basmala.style.setProperty("font-size", target + "px");
  }
}

let pageReadySignalled = false;

/** Reveals the page and tells the host that no further layout work is pending. */
function signalPageReady() {
  if (pageReadySignalled) return;
  pageReadySignalled = true;
  if (pageElement) pageElement.classList.add("is-ready");
  document.documentElement.classList.add("page-ready");
  postPageMessage({ type: "ready" });
}

/**
 * Whether the page has a box to be measured in. The lines are fractions of the
 * page's height, so a box with no size is not a small page: it is a page whose
 * every row collapses to nothing, which gathers the whole text in a strip at the
 * middle and can never be undone, because the fit runs once.
 */
function boxIsMeasured() {
  return !!pageElement && pageElement.clientWidth > 0 && pageElement.clientHeight > 0;
}

/** The box size the page was last fitted to, so an unchanged box costs nothing. */
let fittedWidth = 0;
let fittedHeight = 0;

/**
 * Measures and lays the page out, and refuses to do it against a box that has no
 * size. Returns whether the page is laid out.
 */
function layOutPage() {
  if (!boxIsMeasured()) return false;
  fitMushafText();
  fitRowHeight();
  // Recorded after the fit, not before: sideways the page is as tall as its
  // rows make it, so the fit itself changes the height. A size recorded
  // before it never matches the box afterwards, and the resize observer then
  // re-fits a page that was already laid out for this shape — each pass
  // feeding the next pass's row height back into the font size.
  fittedWidth = pageElement.clientWidth;
  fittedHeight = pageElement.clientHeight;
  // The frames are measured against the final metrics of the page, so they are
  // redrawn once the fit has settled instead of tracking the intermediate ones.
  selectMushafElements(selectedIds);
  selectRecitationAyah(recitationAyahId);
  selectRecitationWord(recitationWordId);
  setTasmi3Reveal(tasmi3Reveal);
  renderTopicBandBoxes(topicBands);
  if (lastHighlightEntries) applyMushafHighlights(lastHighlightEntries);
  return true;
}

/**
 * Waits for the page to get a real box, then lays it out. A page that is asked
 * to fit before it has a size is retried rather than fitted, because a fit
 * against nothing is permanent.
 */
function waitForBoxAndLayOut() {
  if (layOutPage()) {
    signalPageReady();
    return;
  }
  let attempts = 0;
  const retry = () => {
    if (pageReadySignalled) return;
    if (layOutPage()) {
      signalPageReady();
      return;
    }
    attempts += 1;
    if (attempts < 120) requestAnimationFrame(retry);
  };
  requestAnimationFrame(retry);
}

// The fit runs once, while the page is still hidden, so the first visible paint
// already carries the final metrics. Re-fitting after paint is what produced
// the visible font-size jump during page turns.
function preparePage() {
  waitForBoxAndLayOut();
}

let SCROLL_MODE = false;

/**
 * Sideways the page runs taller than the screen and the reader scrolls through
 * it; upright the whole page is fitted to the screen. The mode follows the
 * document's own box, so turning the phone re-lays this page out instead of
 * rebuilding it: a rebuild is what left the reader watching a blank page that
 * kept re-drawing itself.
 */
function setScrollMode(wanted) {
  if (wanted === SCROLL_MODE) return false;
  SCROLL_MODE = wanted;
  document.documentElement.classList.toggle("scroll-mode", wanted);
  // A page that was scrolled down would otherwise open halfway in the fitted
  // view, with the top of the page above the screen.
  if (!wanted) window.scrollTo(0, 0);
  return true;
}

/** The mode the host last named, or null while the page decides for itself. */
let hostScrollMode = null;

/**
 * The orientation to lay out for. Once the host has named it, that answer is
 * the one used: a WebView can go on reporting the size it had before the turn,
 * and a page that re-decides from that viewport would undo the host's re-layout
 * and come back fitted to the wrong shape.
 */
function viewportScrollMode() {
  if (hostScrollMode !== null) return hostScrollMode;
  return window.innerWidth > window.innerHeight;
}

setScrollMode(viewportScrollMode());

/**
 * Reveals the re-laid-out page and reports the refit over on the first frame
 * the browser has actually painted. A frame callback runs before its frame is
 * painted, so the task queued from inside it is the first moment the new
 * metrics are on screen. The host lifts its veil on this report: anything later
 * than this frame is the reader waiting at a page that is already drawn.
 */
function finishRefit(reveal, origin) {
  requestAnimationFrame(function () {
    reveal();
    setTimeout(function () {
      postPageMessage({ type: "refit-end", origin: origin, laidOut: true });
    }, 0);
  });
}

/**
 * Lays the page out again, on the host's word. The host knows the phone was
 * turned; a WebView does not always report that as a resize, and a page that is
 * never told keeps the size it was fitted to on the other side of the turn: the
 * text stays huge, overflows the column and the rest of the page is left empty.
 * The host names the mode too, so the page never guesses it from a viewport
 * that may still be reporting the old size.
 */
function relayoutNow(scrollMode) {
  if (typeof scrollMode === "boolean") hostScrollMode = scrollMode;
  const modeChanged = setScrollMode(viewportScrollMode());
  if (!boxIsMeasured() || !pageReadySignalled) {
    postPageMessage({ type: "refit-end", origin: "host", laidOut: false });
    return;
  }
  if (
    !modeChanged &&
    pageElement.clientWidth === fittedWidth &&
    pageElement.clientHeight === fittedHeight
  ) {
    postPageMessage({ type: "refit-end", origin: "host", laidOut: false });
    return;
  }
  postPageMessage({ type: "refit-start", origin: "host" });
  // Only a mode change (the phone turned) may blank the page while it
  // re-fits, and the host veil covers that. Blanking for a same-mode size
  // wobble is the flash readers saw on every page turn: the page vanished
  // for a few frames and came back identical.
  if (modeChanged) {
    document.documentElement.classList.remove("page-ready");
    if (pageElement) pageElement.classList.remove("is-ready");
  }
  layOutPage();
  finishRefit(function () {
    if (pageElement) pageElement.classList.add("is-ready");
    document.documentElement.classList.add("page-ready");
  }, "host");
}

window.relayoutMushafPage = relayoutNow;

const FONTS_FROM_FILE = ${fontsFromFile ? 'true' : 'false'};

/** True when a font face of this page could not be loaded. */
function fontFaceFailed() {
  let failed = false;
  if (document.fonts && document.fonts.forEach) {
    document.fonts.forEach((face) => {
      if (face.status === "error") failed = true;
    });
  }
  return failed;
}

/**
 * Fonts are read from files in the app cache. If this phone's WebView refuses
 * that, the host rebuilds the page with the font inside the HTML instead.
 */
function reportFontFileFailure() {
  if (FONTS_FROM_FILE) postPageMessage({ type: "font-failed" });
}

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    if (fontFaceFailed()) reportFontFileFailure();
    preparePage();
  });
  // Font loading can stall; the page must never stay hidden.
  setTimeout(() => {
    if (!pageReadySignalled) {
      reportFontFileFailure();
      preparePage();
    }
  }, 1200);
} else {
  preparePage();
}

// A viewport change (rotation, split screen) invalidates the fit. The page is
// hidden for the recalculation so the new metrics are never painted as a jump.
let refitScheduled = false;
function scheduleRefit() {
  if (refitScheduled) return;
  refitScheduled = true;
  requestAnimationFrame(() => {
    refitScheduled = false;
    // The box also decides the mode, so a rotation flips it here, on the
    // document already on screen.
    const modeChanged = setScrollMode(viewportScrollMode());
    // A box with no size is a layout in progress, not a new layout: the page is
    // left exactly as it is and the next real size brings the refit.
    if (!boxIsMeasured()) return;
    if (
      !modeChanged &&
      pageReadySignalled &&
      pageElement.clientWidth === fittedWidth &&
      pageElement.clientHeight === fittedHeight
    ) {
      return;
    }
    // Before the first fit, preparePage owns the layout: it runs once the fonts
    // are ready, and it already waits for a real box.
    if (!pageReadySignalled) return;
    postPageMessage({ type: "refit-start", origin: "self" });
    // Same rule as the host refit: never blank an already-painted page for
    // a same-mode resize. The pager resizes pages as they settle, and
    // hiding here flashed a blank sheet on every turn. The refit below
    // still runs; it just paints over the visible page in one frame.
    if (modeChanged) {
      document.documentElement.classList.remove("page-ready");
      if (pageElement) pageElement.classList.remove("is-ready");
    }
    layOutPage();
    finishRefit(function () {
      if (pageElement) pageElement.classList.add("is-ready");
      document.documentElement.classList.add("page-ready");
    }, "self");
  });
}
window.addEventListener("resize", scheduleRefit);

// The box can also change size without the viewport changing: a panel opening,
// the keyboard, or a native call that makes the system re-lay the view out. The
// observer is the reason a page that was fitted against a wrong size recovers
// instead of staying broken until the document reloads.
if (typeof ResizeObserver === "function" && pageElement) {
  new ResizeObserver(() => scheduleRefit()).observe(pageElement);
}

let pointerStart = null;
let isPanning = false;
let lastPostedDx = 0;
let longPressTimer = null;
let longPressTriggered = false;
// A pointer that travelled across the page must not be reported as a tap: a
// swipe that ends on a word would otherwise open the word toolbar a moment
// after the page had already been turned, which the reader never asked for.
const TAP_SLOP_PX = 8;
let gestureTravel = 0;
let swallowClick = false;

// Every message crosses the native bridge, so sub-pixel pointer noise is
// dropped: only a meaningful horizontal change is relayed to the host, and
// at most one update per animation frame — a fast drag used to post a
// message for nearly every pointermove, each one waking the host's JS thread
// in the middle of the gesture it was driving.
const PAN_UPDATE_THRESHOLD_PX = 2;
let panUpdateFrame = null;
let pendingPanUpdate = null;

function postPanUpdate(dx, dy) {
  pendingPanUpdate = { dx: dx, dy: dy };
  if (panUpdateFrame !== null) return;
  panUpdateFrame = requestAnimationFrame(() => {
    panUpdateFrame = null;
    if (pendingPanUpdate) {
      postPageMessage({ type: "pan-update", dx: pendingPanUpdate.dx, dy: pendingPanUpdate.dy });
      pendingPanUpdate = null;
    }
  });
}

function dropPendingPanUpdate() {
  if (panUpdateFrame !== null) cancelAnimationFrame(panUpdateFrame);
  panUpdateFrame = null;
  pendingPanUpdate = null;
}

document.body.addEventListener("pointerdown", (event) => {
  swallowClick = false;
  gestureTravel = 0;
  const button = event.target.closest("button[data-kind]");
  if (event.button !== 0) {
    pointerStart = null;
    isPanning = false;
    return;
  }
  // Reset on every touch, not only when a long-press timer is armed: while the
  // recitation plays (focus mode) no timer is armed, and a flag left over from
  // the long press that picked the verse made every later tap look like the end
  // of a long press, so the page swallowed all taps and the player never hid.
  longPressTriggered = false;
  if (button && !recitationFocus) {
    longPressTimer = window.setTimeout(() => {
      longPressTriggered = true;
      emitSelection(button, "longPress");
    }, 500);
  }
  // Sideways the page scrolls, so the pointer is left to the scroller; the
  // horizontal drag is still reported from the move events below, which is what
  // turns the page there.
  if (!SCROLL_MODE) document.body.setPointerCapture(event.pointerId);
  pointerStart = { x: event.clientX, y: event.clientY, time: Date.now() };
  isPanning = false;
  lastPostedDx = 0;
});

document.body.addEventListener("pointermove", (event) => {
  if (!pointerStart) return;
  const dx = event.clientX - pointerStart.x;
  const dy = event.clientY - pointerStart.y;
  gestureTravel = Math.max(gestureTravel, Math.abs(dx), Math.abs(dy));
  if (gestureTravel > TAP_SLOP_PX && longPressTimer !== null) {
    window.clearTimeout(longPressTimer);
    longPressTimer = null;
  }
  if (!isPanning && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.1) {
    isPanning = true;
    lastPostedDx = dx;
    postPageMessage({ type: "pan-start", x: event.clientX, y: event.clientY });
    postPageMessage({ type: "pan-update", dx: dx, dy: dy });
    return;
  }
  if (isPanning && Math.abs(dx - lastPostedDx) >= PAN_UPDATE_THRESHOLD_PX) {
    lastPostedDx = dx;
    postPanUpdate(dx, dy);
  }
});

document.body.addEventListener("pointerup", (event) => {
  if (!pointerStart) return;
  const dx = event.clientX - pointerStart.x;
  const dy = event.clientY - pointerStart.y;
  const dt = Math.max(1, Date.now() - pointerStart.time);
  const vx = (dx / dt) * 1000;
  const wasPanning = isPanning;
  if (longPressTimer !== null) {
    window.clearTimeout(longPressTimer);
    longPressTimer = null;
  }
  pointerStart = null;
  isPanning = false;
  swallowClick = gestureTravel > TAP_SLOP_PX || longPressTriggered;
  // The end message carries the final dx, so a coalesced update still queued
  // for the next frame would only move the strip backwards after the turn.
  dropPendingPanUpdate();
  if (wasPanning) {
    postPageMessage({ type: "pan-end", dx: dx, vx: vx });
  }
});

document.body.addEventListener("pointercancel", () => {
  if (longPressTimer !== null) {
    window.clearTimeout(longPressTimer);
    longPressTimer = null;
  }
  dropPendingPanUpdate();
  if (isPanning) {
    postPageMessage({ type: "pan-cancel" });
  }
  swallowClick = gestureTravel > TAP_SLOP_PX;
  pointerStart = null;
  isPanning = false;
});

document.addEventListener("click", (event) => {
  if (swallowClick) {
    swallowClick = false;
    return;
  }
  // The listen button of the difference card is a sound, not a selection: the
  // press is answered before any of the page's own tap handling runs, so the
  // card stays open while the word plays.
  const listen = event.target.closest(".card-word-listen");
  if (listen) {
    const card = listen.closest("#shuba-diff-pop");
    const word = card && card.dataset.key;
    if (word) {
      const parts = word.split(":");
      const reading = listen.dataset.reading === "hafs" ? "hafs" : "shuba";
      const key = reading + ":" + word;
      const sounding = cardWordAudio.key === key && cardWordAudio.phase !== "idle";
      if (sounding) {
        cardWordAudio = { key: null, phase: "idle" };
        paintCardListen();
        postPageMessage({ type: "card-word-audio-stop" });
      } else {
        // The spinner goes up at once; the host confirms it when the sound opens.
        cardWordAudio = { key: key, phase: "loading" };
        paintCardListen();
        postPageMessage({
          type: "card-word-audio",
          reading: reading,
          surahNumber: Number(parts[0]),
          ayahNumber: Number(parts[1]),
          position: Number(parts[2]),
        });
      }
    }
    return;
  }
  // A word the take flagged answers a tap with the word and what he said for
  // it, and nothing else on the page moves.
  const flaggedWord = event.target.closest(".word.tasmi3-flagged");
  if (flaggedWord) {
    showTasmi3WordPop(flaggedWord);
    return;
  }
  hideTasmi3WordPop();
  // A tap on a marked word answers with the two readings; any other tap closes
  // that card and behaves exactly as it did before.
  const diffWord = event.target.closest(".word[data-hafs]");
  if (diffWord && document.body.classList.contains("shuba-diff-on")) {
    showShubaDiffPop(diffWord);
    return;
  }
  hideShubaDiffPop();
  // While the recitation runs the page is in focus mode: a tap never changes
  // the selection, so the only frame in view stays the one following the
  // reciter. The tap is still reported as a background tap, which the host uses
  // to hide or reveal the mini player so the reader can see the verse beneath it.
  if (recitationFocus) {
    postPageMessage({ type: "background" });
    return;
  }
  const button = event.target.closest("button[data-kind]");
  if (!button) {
    // Nothing on the page was hit: the reader is dismissing the open tools. It
    // has to be reported from inside the page, because a dismiss layer drawn
    // over the page in the host would swallow the taps meant for other ayahs.
    postPageMessage({ type: "background" });
    return;
  }
  emitSelection(button, "tap");
});

/**
 * Reports the page's first word as a long press. The tour uses it to open the
 * word menu on a step, so the menu he sees is the real one at the real word.
 */
window.tourPressWord = function () {
  const wordButton = document.querySelector('button[data-kind="word"]');
  if (wordButton) {
    emitSelection(wordButton, "longPress");
  }
};

/**
 * The tour's way into the شعبة difference card: open it on the first word the
 * two readings write differently. Safe to call more than once - the card is
 * only rebuilt when it is not already showing that word, so a retry cannot
 * close what it just opened.
 */
window.tourPressShubaWord = function () {
  const word = document.querySelector(".word[data-hafs]");
  if (!word) return false;
  const key = word.dataset.surah + ":" + word.dataset.ayah + ":" + word.dataset.pos;
  const pop = document.getElementById("shuba-diff-pop");
  if (pop && !pop.hidden && pop.dataset.key === key) return true;
  showShubaDiffPop(word);
  return true;
};

/**
 * Plays the شعبة reading of the word the card is showing, through the card's own
 * listen button, so the tour demonstrates the difference instead of describing
 * it. Reports whether the button was there to press.
 */
window.tourPlayShubaDiff = function () {
  const button = document.querySelector(
    '#shuba-diff-pop .card-word-listen[data-reading="shuba"]',
  );
  if (!button) return false;
  button.click();
  return true;
};

function emitSelection(button, gesture) {
  const rect = button.getBoundingClientRect();
  postPageMessage({
    type: button.dataset.kind,
    surahNumber: Number(button.dataset.surah),
    ayahNumber: Number(button.dataset.ayah),
    wordId: button.dataset.wordId,
    gesture: gesture,
    rect: {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height
    }
  });
}

window.addEventListener("message", (event) => {
  if (event.data && event.data.source === "mushaf-page-parent") {
    if (event.data.selectedElementIds !== undefined) {
      selectMushafElements(event.data.selectedElementIds);
    }
    if (event.data.activeAyahId !== undefined) {
      selectRecitationAyah(event.data.activeAyahId);
    }
    if (event.data.activeWordId !== undefined) {
      selectRecitationWord(event.data.activeWordId);
    }
    if (event.data.recitationFocus !== undefined) {
      setRecitationFocus(event.data.recitationFocus);
    }
    if (event.data.hiddenAyahIds !== undefined) {
      setTasmi3Hidden(event.data.hiddenAyahIds);
    }
    if (event.data.tasmi3Reveal !== undefined) {
      setTasmi3Reveal(event.data.tasmi3Reveal);
    }
    if (event.data.shubaDiff !== undefined) {
      setShubaDiff(event.data.shubaDiff);
    }
    if (event.data.cardWordAudio !== undefined) {
      window.setCardWordAudio(event.data.cardWordAudio);
    }
    if (event.data.highlights !== undefined) {
      applyMushafHighlights(event.data.highlights);
    }
    if (event.data.topicBands !== undefined) {
      applyTopicBands(event.data.topicBands);
    }
    if (event.data.relayout) {
      window.relayoutMushafPage?.(event.data.scrollMode);
    }
    if (event.data.tourCommand === "word-press") {
      window.tourPressWord?.();
    }
    if (event.data.tourCommand === "shuba-word-press") {
      window.tourPressShubaWord?.();
    }
    if (event.data.tourCommand === "shuba-play") {
      window.tourPlayShubaDiff?.();
    }
  }
});
${scrollPerfScript}
</script>
</body>
</html>`;
}

function isPageMessage(value: unknown): value is PageMessage {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false;
  }
  if (value.type === 'pan-start') {
    return typeof value.x === 'number' && typeof value.y === 'number';
  }
  if (value.type === 'pan-update') {
    return typeof value.dx === 'number' && typeof value.dy === 'number';
  }
  if (value.type === 'pan-end') {
    return typeof value.dx === 'number' && typeof value.vx === 'number';
  }
  if (value.type === 'pan-cancel') {
    return true;
  }
  if (value.type === 'perf-scroll') {
    return (
      typeof value.ms === 'number' &&
      Number.isFinite(value.ms) &&
      value.ms >= 0 &&
      typeof value.distance === 'number' &&
      Number.isFinite(value.distance)
    );
  }
  if (
    value.type === 'ready' ||
    value.type === 'font-failed' ||
    value.type === 'refit-start' ||
    value.type === 'refit-end'
  ) {
    return true;
  }
  if (value.type === 'card-word-audio-stop') {
    return true;
  }
  if (value.type === 'card-word-audio') {
    return (
      (value.reading === 'hafs' || value.reading === 'shuba') &&
      typeof value.surahNumber === 'number' &&
      Number.isInteger(value.surahNumber) &&
      value.surahNumber > 0 &&
      typeof value.ayahNumber === 'number' &&
      Number.isInteger(value.ayahNumber) &&
      value.ayahNumber > 0 &&
      typeof value.position === 'number' &&
      Number.isInteger(value.position) &&
      value.position > 0
    );
  }
  if (value.type === 'background') {
    return true;
  }
  if (
    (value.type !== 'word' && value.type !== 'ayah') ||
    typeof value.surahNumber !== 'number' ||
    !Number.isInteger(value.surahNumber) ||
    typeof value.ayahNumber !== 'number' ||
    !Number.isInteger(value.ayahNumber) ||
    !isElementRect(value.rect)
  ) {
    return false;
  }
  return (
    value.surahNumber > 0 &&
    value.ayahNumber > 0 &&
    (value.type === 'ayah' ||
      (typeof value.wordId === 'string' &&
        value.wordId.length > 0))
  );
}

function isElementRect(value: unknown): value is ElementRect {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y) &&
    typeof value.width === 'number' &&
    Number.isFinite(value.width) &&
    typeof value.height === 'number' &&
    Number.isFinite(value.height)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Stable empty list so a page with no bands never re-renders on a new array. */
const NO_TOPIC_BANDS: TopicBand[] = [];

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    minHeight: 0,
    alignSelf: 'center',
  },
  webView: {
    flex: 1,
  },
});
