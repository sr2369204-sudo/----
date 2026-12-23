import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  Dimensions,
  Image,
  LayoutChangeEvent,
  Platform,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import PagerView, {
  type PageScrollStateChangedNativeEvent,
  type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';

import type { Highlight } from '@/features/annotations/types';
import { useTourAnchor } from '@/features/onboarding';
import type { CachedMushafPage } from '@/features/reader/services/mushaf-page-cache';
import type { RefitOrigin } from '@/features/reader/components/rotationTurn';
import {
  fitPageCanvas,
  pageCanvasForSlot,
  resolveStableSlotSize,
  shouldRepickCanvas,
  type CanvasFit,
  type PageCanvas,
} from './page-canvas';
import { perfEnd, perfStart } from '@/features/reader/services/reader-perf';
import { pageSnapshotUri } from '@/features/reader/services/page-snapshot';
import { getNativePage } from '@/features/reader/services/native-page';
import { NativeMushafPage } from './NativeMushafPage';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import {
  MUSHAF_FRAME_INSET_X,
  MUSHAF_FRAME_INSET_Y,
  MushafFrame,
} from './MushafFrame';
import {
  MushafPageViewer,
  type ElementRect,
  type TopicBand,
} from './MushafPageViewer';
import {
  FORWARD_MOUNT_RADIUS,
  indexForPage,
  needsRecenter,
  pageForIndex,
  planHostSync,
  reduceSettle,
  shouldMountPage,
  windowForAnchor,
  type PagerWindow,
  type TurnDirection,
  type SettleEvent,
  type SettleState,
} from './pager-math';
import type {
  CardWordAudioState,
  CardWordAudioTarget,
} from '@/features/reader/hooks/use-card-word-audio';

export type SwipePageViewerProps = {
  currentPage: CachedMushafPage;
  prevPage: CachedMushafPage | null;
  nextPage: CachedMushafPage | null;
  /** Two pages back and two ahead, mounted quietly once the nearer pages are painted. */
  prev2Page?: CachedMushafPage | null;
  next2Page?: CachedMushafPage | null;
  /** Three pages each way: mounted ahead in the turn direction so a run of
   * quick turns never lands on a page that is still painting. */
  prev3Page?: CachedMushafPage | null;
  next3Page?: CachedMushafPage | null;
  /** Four and five pages each way: data ready before fast turns reach them. */
  prev4Page?: CachedMushafPage | null;
  next4Page?: CachedMushafPage | null;
  prev5Page?: CachedMushafPage | null;
  next5Page?: CachedMushafPage | null;
  /** Sideways: the page fills the slot and scrolls instead of fitting whole. */
  scrollPage?: boolean;
  /**
   * Native-text display (reader.nativeText): pages render as RN Text from
   * bundled layout, no WebView. Off restores the WebView page exactly.
   */
  nativeText?: boolean;
  fontSize: number;
  markerScale?: number;
  showTajweed: boolean;
  /** Marks the words whose letters differ in the Shuba reading. */
  showShubaDiff?: boolean;
  /** The word whose Shuba sound is playing right now, if any. */
  cardWordAudio?: CardWordAudioState | null;
  /** A press on the listen button of a difference card. */
  onCardWordAudioPress?: (target: CardWordAudioTarget) => void;
  /** The card closed, or its button was pressed again, while the word played. */
  onCardWordAudioStop?: () => void;
  isDark: boolean;
  highlights: Highlight[];
  /** Document ids of the selected elements: one word, or a run of ayahs. */
  selectedElementIds: string[] | null;
  /** Coloured bands grouping the current page's ayahs by thematic section. */
  topicBands?: TopicBand[];
  hiddenAyahIds?: string[];
  /** Starts each page hidden before its WebView paints during memorisation. */
  tasmi3Active?: boolean;
  /** Document id of the ayah being recited right now, if any. */
  activeAyahId: string | null;
  /** Document id of the word being recited right now, if any. */
  activeWordId: string | null;
  /** True while a recitation is running: only its frame is drawn. */
  recitationFocus: boolean;
  /** Memorisation progress and completed-ayah review marks shown on the page. */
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
  /** Fired when a tap on the page misses every word and ayah. */
  onBackgroundPress: () => void;
  /**
   * Fired once the pager has come to rest on a new page. The page number is
   * the prepared page it turned to, so the host commits exactly what is
   * already on screen instead of guessing from its own still-loading data.
   */
  onPageTurn: (targetPageNumber: number) => void;
  onInteractionError: (message: string) => void;
  /** Tint of the indicator shown until the centred page has finished painting. */
  loadingColor?: string;
  /**
   * Fired when the centred page has finished building its new sheet after
   * the phone turned, so the host can lift the rotation veil.
   */
  onCurrentPageRefit?: (refitting: boolean, origin: RefitOrigin, didLayout: boolean) => void;
};

/**
 * How long after a turn settles before a not-yet-started page ahead in the
 * turn direction begins building. Mounting it in the settle commit built a
 * whole WebView document on the JS thread in the very frame the landed page
 * should paint, which showed as a flash on every single turn. A short beat
 * lets the landing paint first; the page is still built long before a second
 * or third quick turn can reach it.
 */
const FORWARD_MOUNT_DELAY_MS = 120;

/**
 * How long after a real turn or shape-class change container measurements
 * may still refine the locked slot size before it locks again. Rotation
 * produces transient sizes on its way to the final one; this window lets
 * them converge behind the veil instead of locking a mid-turn shape.
 */
const SLOT_REFINE_MS = 800;

/**
 * The mushaf pager: a native paged view (Jetpack Compose `HorizontalPager`
 * on Android, a paged SwiftUI view on iOS) instead of a hand-rolled gesture
 * and animation, so the turn has the operating system's own paging physics,
 * snap, and touch coordination with the page WebViews.
 *
 * Children are page numbers in ascending order under an RTL layout, so the
 * next page sits to the left and a rightward swipe turns to it, exactly as
 * the previous strip behaved. The child list is a fixed window of slots (see
 * pager-math): only the resting page and its neighbours mount a WebView —
 * three while the pager moves, plus one extra ahead in the turn direction —
 * and the remaining slots are empty placeholders, so the native index of a
 * page never shifts under the reader's finger. Programmatic movement is the
 * host changing `currentPage`: an adopted turn is a no-op here, anything
 * else jumps without animation. Rotation needs no offset maths: the pager
 * keeps its index while its pages resize and re-fit.
 */
export const SwipePageViewer = memo(function SwipePageViewer({
  currentPage,
  prevPage,
  nextPage,
  prev2Page = null,
  next2Page = null,
  prev3Page = null,
  next3Page = null,
  prev4Page = null,
  next4Page = null,
  prev5Page = null,
  next5Page = null,
  fontSize,
  scrollPage = false,
  nativeText = false,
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
  hiddenAyahIds = NO_HIDDEN_AYAHS,
  tasmi3Active = false,
  activeAyahId,
  activeWordId,
  recitationFocus,
  onWordPress,
  onAyahPress,
  onBackgroundPress,
  onPageTurn,
  onInteractionError,
  loadingColor: _loadingColor,
  onCurrentPageRefit,
}: SwipePageViewerProps) {
  const currentPageNumber = currentPage.page.pageNumber;

  // The slot size, measured on the container alone and then locked (see
  // resolveStableSlotSize): the system bars coming and going as the reader
  // swipes re-measure the container taller and shorter, and re-fitting to
  // each measurement made the page grow, shrink, and shift while reading.
  // Only a real turn or shape-class change adopts a new size, and for a
  // short settle after such a change measurements may still refine it —
  // behind the rotation veil, never mid-read. Pages themselves are never
  // measured or re-laid-out.
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const slotRefineUntilRef = useRef(0);
  const handleContainerLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const next = { width: Math.round(width), height: Math.round(height) };
    setContainerSize((previous) => {
      const refining = Date.now() < slotRefineUntilRef.current;
      const resolved = resolveStableSlotSize(previous, next, refining);
      if (resolved !== previous && !refining && previous.width > 0) {
        // A turn or shape-class change: let the measurements that follow
        // converge on the final size, then the lock closes again.
        slotRefineUntilRef.current = Date.now() + SLOT_REFINE_MS;
      }
      return resolved;
    });
  }, []);
  // The sheet is shaped like this device (see pageCanvasForSlot), picked
  // from the window before first paint so pages are built on it directly,
  // and re-picked only on a turn or a shape-class change — never while
  // reading, so a page can never rebuild under the reader's eye.
  const [storedCanvas, setStoredCanvas] = useState<PageCanvas | null>(null);
  const candidateCanvas = pageCanvasForSlot(
    scrollPage,
    containerSize.width || Dimensions.get('window').width,
    containerSize.height || Dimensions.get('window').height,
    MUSHAF_FRAME_INSET_X,
    MUSHAF_FRAME_INSET_Y,
  );
  const canvas =
    storedCanvas === null || shouldRepickCanvas(storedCanvas, candidateCanvas)
      ? candidateCanvas
      : storedCanvas;
  if (canvas !== storedCanvas) {
    setStoredCanvas(canvas);
  }
  const fit = useMemo(
    () =>
      fitPageCanvas(
        canvas,
        containerSize.width,
        containerSize.height,
        MUSHAF_FRAME_INSET_X,
        MUSHAF_FRAME_INSET_Y,
      ),
    [canvas, containerSize.height, containerSize.width],
  );

  // The page the pager rests on. It moves only when a turn settles (or the
  // host jumps), so the centred page's highlights, selection, and touch
  // handling stay put while a neighbouring page is sliding in.
  const [selectedPage, setSelectedPage] = useState(currentPageNumber);
  // The page the pager is travelling to, known the moment a turn starts.
  // The mount window follows it immediately; anchoring only on the resting
  // page meant fast consecutive turns outran the mounted pages, because
  // the resting page does not move until the pager settles.
  const [targetPage, setTargetPage] = useState(currentPageNumber);
  const [isIdle, setIsIdle] = useState(true);
  const [readyPages, setReadyPages] = useState<ReadonlySet<number>>(() => new Set<number>());
  // Direction of the last settled turn. Pages ahead in this direction mount
  // immediately and one page deeper (see FORWARD_MOUNT_RADIUS), so flipping
  // two or three pages in a row lands on painted pages instead of a spinner.
  const [turnDirection, setTurnDirection] = useState<TurnDirection>(0);
  // Resting page whose forward outer pages may start building (see
  // FORWARD_MOUNT_DELAY_MS). Pages already started are never torn down.
  const [forwardArmedFor, setForwardArmedFor] = useState<number | null>(null);
  useEffect(() => {
    if (turnDirection === 0 || forwardArmedFor === selectedPage) {
      return undefined;
    }
    const timer = setTimeout(() => setForwardArmedFor(selectedPage), FORWARD_MOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [forwardArmedFor, selectedPage, turnDirection]);

  // The fixed child window and the index the pager starts on. `initialPage`
  // is captured once: the native view treats a changed value as a reset.
  const [pagerWindow, setPagerWindow] = useState<PagerWindow>(() =>
    windowForAnchor(currentPageNumber),
  );
  const [initialPage] = useState(() =>
    indexForPage(currentPageNumber, windowForAnchor(currentPageNumber)),
  );
  const pagerRef = useRef<PagerView>(null);
  const windowRef = useRef(pagerWindow);
  useLayoutEffect(() => {
    windowRef.current = pagerWindow;
  });

  const settleRef = useRef<SettleState>({
    restingPage: currentPageNumber,
    pendingPage: null,
    idle: true,
  });
  const onPageTurnRef = useRef(onPageTurn);
  useLayoutEffect(() => {
    onPageTurnRef.current = onPageTurn;
  });

  const dispatchSettle = useCallback((event: SettleEvent) => {
    const previousRestingPage = settleRef.current.restingPage;
    const { state, notifyPage } = reduceSettle(settleRef.current, event);
    settleRef.current = state;
    if (notifyPage !== null) {
      perfEnd('page-turn', 'page-turn settle', `to page ${notifyPage}`);
      setTurnDirection(notifyPage > previousRestingPage ? 1 : -1);
      setSelectedPage(notifyPage);
      onPageTurnRef.current(notifyPage);
    }
  }, []);

  const handlePageSelected = useCallback(
    (event: PagerViewOnPageSelectedEvent) => {
      const pageNumber = pageForIndex(event.nativeEvent.position, windowRef.current);
      setTargetPage(pageNumber);
      setTurnDirection((previous) =>
        pageNumber === settleRef.current.restingPage
          ? previous
          : pageNumber > settleRef.current.restingPage
            ? 1
            : -1,
      );
      dispatchSettle({ type: 'selected', pageNumber });
    },
    [dispatchSettle],
  );

  const handleScrollStateChanged = useCallback(
    (event: PageScrollStateChangedNativeEvent) => {
      const { pageScrollState } = event.nativeEvent;
      if (pageScrollState === 'dragging') {
        perfStart('page-turn');
      }
      setIsIdle(pageScrollState === 'idle');
      dispatchSettle({ type: 'scroll-state', idle: pageScrollState === 'idle' });
    },
    [dispatchSettle],
  );

  // Page data the host has handed over, kept by page number. The host only
  // ever passes the current page and its ±2 neighbours; caching them here is
  // what lets a page stay mounted as the window of props slides past it, so
  // flipping back and forth never rebuilds a WebView that was just painted.
  const entries = useMemo(() => {
    const map = new Map<number, CachedMushafPage>();
    for (const entry of [
      prev5Page, prev4Page, prev3Page, prev2Page, prevPage, currentPage,
      nextPage, next2Page, next3Page, next4Page, next5Page,
    ]) {
      if (entry) map.set(entry.page.pageNumber, entry);
    }
    return map;
  }, [prev5Page, prev4Page, prev3Page, prev2Page, prevPage, currentPage,
      nextPage, next2Page, next3Page, next4Page, next5Page]);

  // A page the pager did not turn to itself (opening the reader, the page
  // index, a bookmark, recitation advancing) is adopted with an instant
  // jump. A page it did turn to is already resting, so the host adopting
  // the reported turn plans no movement at all.
  useLayoutEffect(() => {
    const plan = planHostSync(currentPageNumber, settleRef.current.restingPage, windowRef.current);
    if (plan.action === 'none') {
      return;
    }
    settleRef.current = { restingPage: currentPageNumber, pendingPage: null, idle: true };
    setTurnDirection(0);
    setSelectedPage(currentPageNumber);
    setTargetPage(currentPageNumber);
    if (plan.action === 'recenter-jump') {
      setPagerWindow(plan.window);
    } else {
      pagerRef.current?.setPageWithoutAnimation(plan.targetIndex);
    }
  }, [currentPageNumber]);

  // Once a re-anchored window has rendered, put the resting page back in the
  // centre in the same commit, before the rebuilt list can paint shifted.
  useLayoutEffect(() => {
    pagerRef.current?.setPageWithoutAnimation(
      indexForPage(settleRef.current.restingPage, pagerWindow),
    );
  }, [pagerWindow]);

  // Re-anchor the window at rest when the reader nears its edge, long before
  // there is no slot left to turn into. This is the only rebuild during
  // ordinary reading, and it happens while nothing is moving.
  if (
    isIdle &&
    currentPageNumber === selectedPage &&
    needsRecenter(selectedPage, pagerWindow)
  ) {
    const nextWindow = windowForAnchor(selectedPage);
    setPagerWindow(nextWindow);
  }

  // Turning the phone swaps every sheet for the other mode's canvas (the
  // slot keys carry the mode, so pages rebuild behind the veil). Readiness
  // from the old sheet says nothing about the new one, and the host veil
  // lifts when the centred page reports its new sheet painted.
  const [veilPending, setVeilPending] = useState(false);
  const [previousScrollPage, setPreviousScrollPage] = useState(scrollPage);
  if (previousScrollPage !== scrollPage) {
    setPreviousScrollPage(scrollPage);
    setVeilPending(true);
    setReadyPages(new Set<number>());
  }

  const hostPageRef = useRef(currentPageNumber);
  const onCurrentPageRefitRef = useRef(onCurrentPageRefit);
  useLayoutEffect(() => {
    hostPageRef.current = currentPageNumber;
    onCurrentPageRefitRef.current = onCurrentPageRefit;
  });
  const markPageReady = useCallback(
    (pageNumber: number) => {
      perfEnd(`page-${pageNumber}`, 'page ready (mount to painted)', `page ${pageNumber}`);
      if (pageNumber === hostPageRef.current) {
        perfEnd('reader-open', 'reader open to first page painted', `page ${pageNumber}`);
        if (veilPending) {
          setVeilPending(false);
          onCurrentPageRefitRef.current?.(false, 'host', true);
        }
      }
      setReadyPages((previous) => {
        // Bounded to the mounted neighbours, pruned as pages report ready.
        const next = new Set<number>();
        for (const ready of previous) {
          if (Math.abs(ready - pageNumber) <= FORWARD_MOUNT_RADIUS + 2) {
            next.add(ready);
          }
        }
        next.add(pageNumber);
        return next;
      });
    },
    [veilPending],
  );

  const pageAnchor = useTourAnchor('reader-page');
  // The شعبة difference card is drawn inside the page's own WebView, so the tour
  // cannot put a hole on the card itself. It lights the page the card appears
  // on instead, which is where the reader's eye already is.
  const shubaWordAnchor = useTourAnchor('shuba-word');

  const renderSlot = (entry: CachedMushafPage): ReactElement => {
  const pageNumber = entry.page.pageNumber;
  const isCurrent = pageNumber === selectedPage;
  return (
    <PageSlot
      key={`${pageNumber}:${nativeText ? 'native' : scrollPage ? 'scroll' : 'fit'}:${canvas.width}x${canvas.height}:${isDark ? 'dark' : 'light'}:${showTajweed ? 'tajweed' : 'plain'}:${tasmi3Active ? 'tasmi3' : 'read'}`}
      data={entry}
      nativeText={nativeText}
      canvas={canvas}
      fit={fit}
      fontSize={fontSize}
      scrollPage={scrollPage}
      markerScale={markerScale}
      showTajweed={showTajweed}
      showShubaDiff={showShubaDiff}
      cardWordAudio={isCurrent ? cardWordAudio : null}
      onCardWordAudioPress={onCardWordAudioPress}
      onCardWordAudioStop={onCardWordAudioStop}
      isDark={isDark}
      // Highlights are painted on neighbours too, before they are reached:
      // injecting them at the moment a page becomes current repainted its
      // overlay in the settle frame.
      highlights={highlights}
      selectedElementIds={isCurrent ? selectedElementIds : null}
      topicBands={isCurrent ? topicBands : NO_TOPIC_BANDS}
      // Keep the memorisation mask on preloaded neighbours too,
      // so a page is blurred before it becomes visible after a swipe.
      hiddenAyahIds={hiddenAyahIds}
      tasmi3Active={tasmi3Active}
      activeAyahId={isCurrent ? activeAyahId : null}
      activeWordId={isCurrent ? activeWordId : null}
      recitationFocus={isCurrent ? recitationFocus : false}
      isInteractive={isCurrent}
      onWordPress={onWordPress}
      onAyahPress={onAyahPress}
      onBackgroundPress={isCurrent ? onBackgroundPress : undefined}
      onInteractionError={onInteractionError}
      onReady={markPageReady}
    />
  );
  };

  const children = (() => {
    const slots: ReactElement[] = [];
    for (let index = 0; index < pagerWindow.length; index += 1) {
      const pageNumber = pageForIndex(index, pagerWindow);
      const entry = entries.get(pageNumber);
      const mount =
        entry !== undefined &&
        shouldMountPage(
          pageNumber,
          selectedPage,
          false,
          readyPages.has(pageNumber),
          turnDirection,
          forwardArmedFor === selectedPage,
          targetPage,
        );
      if (mount && entry) {
        slots.push(renderSlot(entry));
      } else {
        // Never a blank sheet: an unmounted slot shows the stored picture
        // of its page when one exists, and otherwise the framed page with
        // its number — the printed page's own furniture, no spinner.
        slots.push(
          <PlaceholderSlot
            key={`${pageNumber}:${scrollPage ? 'scroll' : 'fit'}:${canvas.width}x${canvas.height}:${isDark ? 'dark' : 'light'}:${showTajweed ? 'tajweed' : 'plain'}:${tasmi3Active ? 'tasmi3' : 'read'}`}
            pageNumber={pageNumber}
            canvas={canvas}
            fit={fit}
            isDark={isDark}
            showTajweed={showTajweed}
            scrollPage={scrollPage}
            nativeText={nativeText}
            highlights={highlights}
            hiddenAyahIds={hiddenAyahIds}
            tasmi3Active={tasmi3Active}
          />,
        );
      }
    }
    return slots;
  })();

  if (Platform.OS === 'web') {
    // The native pager has no web implementation; the web reader shows the
    // current page alone (its own in-page scrolling still applies sideways).
    return (
      <View
        ref={pageAnchor}
        collapsable={false}
        style={styles.container}
        onLayout={handleContainerLayout}>
        <View
          ref={shubaWordAnchor}
          collapsable={false}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {renderSlot(currentPage)}
      </View>
    );
  }

  return (
    <View
      ref={pageAnchor}
      collapsable={false}
      style={styles.container}
      onLayout={handleContainerLayout}>
      <View
        ref={shubaWordAnchor}
        collapsable={false}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <PagerView
        ref={pagerRef}
        style={styles.pager}
        initialPage={initialPage}
        layoutDirection="rtl"
        orientation="horizontal"
        pageMargin={0}
        offscreenPageLimit={FORWARD_MOUNT_RADIUS}
        overScrollMode="never"
        overdrag={false}
        onPageSelected={handlePageSelected}
        onPageScrollStateChanged={handleScrollStateChanged}>
        {children}
      </PagerView>
    </View>
  );
});

type PageSlotProps = {
  data: CachedMushafPage;
  /** The fixed sheet this page is built on. */
  canvas: PageCanvas;
  /** How the sheet sits in the slot: a visual scale and offset, nothing more. */
  fit: CanvasFit;
  /** Style injected by the pager so the slot fills its page. */
  style?: ViewStyle;
  scrollPage: boolean;
  nativeText: boolean;
  fontSize: number;
  markerScale: number;
  showTajweed: boolean;
  /** Marks the words whose letters differ in the Shuba reading. */
  showShubaDiff: boolean;
  /** The word whose Shuba sound is playing right now, if any. */
  cardWordAudio: CardWordAudioState | null;
  onCardWordAudioPress?: (target: CardWordAudioTarget) => void;
  onCardWordAudioStop?: () => void;
  isDark: boolean;
  highlights: Highlight[];
  /** Document ids of the selected elements: one word, or a run of ayahs. */
  selectedElementIds: string[] | null;
  /** Coloured bands grouping the current page's ayahs by thematic section. */
  topicBands: TopicBand[];
  hiddenAyahIds: string[];
  tasmi3Active: boolean;
  /** Document id of the ayah being recited right now, if any. */
  activeAyahId: string | null;
  /** Document id of the word being recited right now, if any. */
  activeWordId: string | null;
  /** True while a recitation is running: only its frame is drawn. */
  recitationFocus: boolean;
  /** Memorisation progress and completed-ayah review marks shown on the page. */
  isInteractive: boolean;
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
  onBackgroundPress?: () => void;
  onInteractionError: (message: string) => void;
  onReady: (pageNumber: number) => void;
};

/**
 * A single pre-rendered mushaf page on its fixed sheet. The component is
 * keyed by page number and mode for its whole lifetime, so turning the
 * pager never reloads a WebView, and the sheet is only ever scaled
 * visually to the slot — never measured, re-laid-out, or re-painted.
 */
const PageSlot = memo(function PageSlot({
  data,
  canvas,
  fit,
  style,
  fontSize,
  scrollPage,
  nativeText,
  markerScale,
  showTajweed,
  showShubaDiff = false,
  cardWordAudio = null,
  onCardWordAudioPress,
  onCardWordAudioStop,
  isDark,
  highlights,
  selectedElementIds,
  topicBands,
  hiddenAyahIds,
  tasmi3Active,
  activeAyahId,
  activeWordId,
  recitationFocus,
  isInteractive,
  onWordPress,
  onAyahPress,
  onBackgroundPress,
  onInteractionError,
  onReady,
}: PageSlotProps) {
  const pageNumber = data.page.pageNumber;
  // The document is invisible until it has fully painted; underneath it
  // sits the stored picture of this page (or the framed sheet), so a turn
  // can never reveal a half-painted or white page. The swap is invisible
  // because the picture is the same page at the same size.
  const [painted, setPainted] = useState(false);
  const handleReady = useCallback(() => {
    setPainted(true);
    onReady(pageNumber);
  }, [onReady, pageNumber]);
  useEffect(() => {
    perfStart(`page-${pageNumber}`);
    if (nativeText) {
      // Native text paints in the mount frame; report ready next tick so
      // the parent's ready set updates outside this render commit.
      const timer = setTimeout(handleReady, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [handleReady, pageNumber, nativeText]);

  return (
    <View
      style={[styles.slot, style]}
      pointerEvents={isInteractive ? 'auto' : 'none'}>
      <View
        style={[
          styles.frame,
          {
            left: fit.offsetX,
            top: fit.offsetY,
            width: fit.frameWidth,
            height: fit.frameHeight,
            transform: [{ scale: fit.scale }],
            transformOrigin: 'top left',
          },
          isDark ? styles.placeholderDark : styles.placeholderLight,
        ]}>
        <MushafFrame width={fit.frameWidth} height={fit.frameHeight} isDark={isDark} />
        {!nativeText && !scrollPage && !tasmi3Active ? (
          <SnapshotImage
            pageNumber={pageNumber}
            canvas={canvas}
            isDark={isDark}
            showTajweed={showTajweed}
          />
        ) : null}
        <View
          style={[
            styles.pageArea,
            { opacity: painted ? 1 : 0 },
            {
              left: MUSHAF_FRAME_INSET_X,
              top: MUSHAF_FRAME_INSET_Y,
              width: canvas.width,
              height: canvas.height,
            },
            isDark ? styles.placeholderDark : styles.placeholderLight,
          ]}>
          {nativeText ? (
            <NativeMushafPage
              page={data.page}
              canvas={canvas}
              showTajweed={showTajweed}
              isDark={isDark}
              highlights={highlights}
              selectedElementIds={selectedElementIds}
              topicBands={topicBands}
              hiddenAyahIds={hiddenAyahIds}
              tasmi3Active={tasmi3Active}
              activeAyahId={activeAyahId}
              activeWordId={activeWordId}
              recitationFocus={recitationFocus}
              onWordPress={onWordPress}
              onAyahPress={onAyahPress}
              onBackgroundPress={onBackgroundPress}
            />
          ) : (
          <MushafPageViewer
            page={data.page}
            fonts={data}
            fontSize={fontSize}
            scrollPage={scrollPage}
            canvas={canvas}
            fit={fit}
            markerScale={markerScale}
            showTajweed={showTajweed}
            showShubaDiff={showShubaDiff}
            cardWordAudio={cardWordAudio}
            onCardWordAudioPress={onCardWordAudioPress}
            onCardWordAudioStop={onCardWordAudioStop}
            isDark={isDark}
            highlights={highlights}
            selectedElementIds={selectedElementIds}
            topicBands={topicBands}
            hiddenAyahIds={hiddenAyahIds}
            tasmi3Active={tasmi3Active}
            activeAyahId={activeAyahId}
            activeWordId={activeWordId}
            recitationFocus={recitationFocus}
            onWordPress={onWordPress}
            onAyahPress={onAyahPress}
            onBackgroundPress={onBackgroundPress}
            onInteractionError={onInteractionError}
            onReady={handleReady}
          />
          )}
        </View>
      </View>
    </View>
  );
});

/** The stored picture of a page, filling the sheet area inside the frame. */
function SnapshotImage({
  pageNumber,
  canvas,
  isDark,
  showTajweed,
}: {
  pageNumber: number;
  canvas: PageCanvas;
  isDark: boolean;
  showTajweed: boolean;
}) {
  const uri = pageSnapshotUri({
    pageNumber,
    isDark,
    showTajweed,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
  });
  if (!uri) {
    return null;
  }
  return (
    <Image
      source={{ uri }}
      resizeMode="stretch"
      style={{
        position: 'absolute',
        left: MUSHAF_FRAME_INSET_X,
        top: MUSHAF_FRAME_INSET_Y,
        width: canvas.width,
        height: canvas.height,
      }}
    />
  );
}

/**
 * A slot whose document is not mounted: the framed sheet with the page's
 * stored picture, or its number when no picture exists yet. Turning into
 * it shows a page, never a blank or a loading indicator.
 */
const PlaceholderSlot = memo(function PlaceholderSlot({
  pageNumber,
  canvas,
  fit,
  isDark,
  showTajweed,
  scrollPage,
  nativeText = false,
  highlights = [],
  hiddenAyahIds = [],
  tasmi3Active = false,
}: {
  pageNumber: number;
  canvas: PageCanvas;
  fit: CanvasFit;
  isDark: boolean;
  showTajweed: boolean;
  scrollPage: boolean;
  nativeText?: boolean;
  highlights?: Highlight[];
  hiddenAyahIds?: string[];
  tasmi3Active?: boolean;
}) {
  const uri = scrollPage
    ? null
    : pageSnapshotUri({
        pageNumber,
        isDark,
        showTajweed,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
      });
  return (
    <View style={styles.slot} pointerEvents="none">
      <View
        style={[
          styles.frame,
          {
            left: fit.offsetX,
            top: fit.offsetY,
            width: fit.frameWidth,
            height: fit.frameHeight,
            transform: [{ scale: fit.scale }],
            transformOrigin: 'top left',
          },
          isDark ? styles.placeholderDark : styles.placeholderLight,
        ]}>
        <MushafFrame width={fit.frameWidth} height={fit.frameHeight} isDark={isDark} />
        {nativeText ? (
          // Any page, however far, is real text immediately: the layout is
          // bundled, so a fast run of turns never lands on a placeholder.
          <View
            style={[
              styles.pageArea,
              {
                left: MUSHAF_FRAME_INSET_X,
                top: MUSHAF_FRAME_INSET_Y,
                width: canvas.width,
                height: canvas.height,
              },
            ]}>
            <NativeMushafPage
              page={getNativePage(pageNumber)}
              canvas={canvas}
              showTajweed={showTajweed}
              isDark={isDark}
              highlights={highlights}
              selectedElementIds={null}
              hiddenAyahIds={hiddenAyahIds}
              tasmi3Active={tasmi3Active}
              onWordPress={() => undefined}
              onAyahPress={() => undefined}
            />
          </View>
        ) : uri ? (
          <Image
            source={{ uri }}
            resizeMode="stretch"
            style={{
              position: 'absolute',
              left: MUSHAF_FRAME_INSET_X,
              top: MUSHAF_FRAME_INSET_Y,
              width: canvas.width,
              height: canvas.height,
            }}
          />
        ) : (
          <View style={styles.placeholderNumber}>
            <Text style={[styles.placeholderNumberText, isDark && styles.placeholderNumberDark]}>
              {toArabicNumberString(pageNumber)}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
});

const NO_HIDDEN_AYAHS: string[] = [];
const NO_TOPIC_BANDS: TopicBand[] = [];

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  pager: {
    flex: 1,
  },
  slot: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  placeholder: {
    flex: 1,
  },
  placeholderLight: {
    backgroundColor: '#fffdf7',
  },
  placeholderDark: {
    backgroundColor: '#191309',
  },
  // Fixed reference size, placed and scaled by transform only. Nothing in
  // this box ever changes size, so the pager cannot make it repaint.
  frame: {
    position: 'absolute',
  },
  pageArea: {
    position: 'absolute',
    overflow: 'hidden',
  },
  placeholderNumber: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderNumberText: {
    fontSize: 28,
    color: '#8a703d',
  },
  placeholderNumberDark: {
    color: '#c5b690',
  },
});
