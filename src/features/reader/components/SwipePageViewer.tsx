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
  ActivityIndicator,
  Dimensions,
  LayoutChangeEvent,
  Platform,
  StyleSheet,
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
  /** Sideways: the page fills the slot and scrolls instead of fitting whole. */
  scrollPage?: boolean;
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
 * How long the pager must rest on a page before the outer pair (±2) is
 * mounted. Building a page means building its whole document on the JS thread
 * and parsing, laying out, and painting it in a new WebView; starting that the
 * moment a turn lands puts the work inside the next gesture. The direct
 * neighbours are always mounted at once, so a turn is never blocked by this:
 * after one turn the page beyond is a direct neighbour and mounts immediately,
 * and the outer page behind it only starts once the pager has settled.
 */
const OUTER_MOUNT_DELAY_MS = 400;

/**
 * How long the centred page may still be painting before a spinner is shown.
 * A page reached by fast flipping is usually ready within a beat; flashing
 * «جاري التحميل» over it for that beat reads as a stall even when the page
 * itself is about to appear, so the indicator only joins a genuine wait
 * (opening the reader, a far jump).
 */
const PENDING_INDICATOR_DELAY_MS = 600;

/**
 * How long after a turn settles before a not-yet-started page ahead in the
 * turn direction begins building. Mounting it in the settle commit built a
 * whole WebView document on the JS thread in the very frame the landed page
 * should paint, which showed as a flash on every single turn. A short beat
 * lets the landing paint first; the page is still built long before a second
 * or third quick turn can reach it.
 */
const FORWARD_MOUNT_DELAY_MS = 350;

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
 * three while the pager moves, the outer pair joining once it has rested —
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
  loadingColor,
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
  const canvasRef = useRef<PageCanvas | null>(null);
  const candidateCanvas = pageCanvasForSlot(
    scrollPage,
    containerSize.width || Dimensions.get('window').width,
    containerSize.height || Dimensions.get('window').height,
    MUSHAF_FRAME_INSET_X,
    MUSHAF_FRAME_INSET_Y,
  );
  if (canvasRef.current === null || shouldRepickCanvas(canvasRef.current, candidateCanvas)) {
    canvasRef.current = candidateCanvas;
  }
  const canvas = canvasRef.current;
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
  const [isIdle, setIsIdle] = useState(true);
  const [readyPages, setReadyPages] = useState<ReadonlySet<number>>(() => new Set<number>());
  const [outerArmedFor, setOuterArmedFor] = useState<number | null>(null);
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
  windowRef.current = pagerWindow;
  // Index to jump to once a re-anchored window has rendered, so the resting
  // page stays centred across the rebuild.
  const pendingCorrectionRef = useRef<number | null>(null);

  const settleRef = useRef<SettleState>({
    restingPage: currentPageNumber,
    pendingPage: null,
    idle: true,
  });
  const onPageTurnRef = useRef(onPageTurn);
  onPageTurnRef.current = onPageTurn;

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
  const entriesRef = useRef(new Map<number, CachedMushafPage>());
  for (const entry of [prev3Page, prev2Page, prevPage, currentPage, nextPage, next2Page, next3Page]) {
    if (entry && entriesRef.current.get(entry.page.pageNumber) !== entry) {
      entriesRef.current.set(entry.page.pageNumber, entry);
    }
  }
  useEffect(() => {
    for (const pageNumber of [...entriesRef.current.keys()]) {
      if (Math.abs(pageNumber - selectedPage) > FORWARD_MOUNT_RADIUS + 4) {
        entriesRef.current.delete(pageNumber);
      }
    }
  }, [selectedPage]);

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
    if (plan.action === 'recenter-jump') {
      pendingCorrectionRef.current = plan.targetIndex;
      setPagerWindow(plan.window);
    } else {
      pagerRef.current?.setPageWithoutAnimation(plan.targetIndex);
    }
  }, [currentPageNumber]);

  // Once a re-anchored window has rendered, put the resting page back in the
  // centre in the same commit, before the rebuilt list can paint shifted.
  useLayoutEffect(() => {
    if (pendingCorrectionRef.current !== null) {
      pagerRef.current?.setPageWithoutAnimation(pendingCorrectionRef.current);
      pendingCorrectionRef.current = null;
    }
  }, [pagerWindow]);

  // Re-anchor the window at rest when the reader nears its edge, long before
  // there is no slot left to turn into. This is the only rebuild during
  // ordinary reading, and it happens while nothing is moving.
  useEffect(() => {
    if (!isIdle || currentPageNumber !== selectedPage) {
      return;
    }
    if (needsRecenter(selectedPage, pagerWindow)) {
      const nextWindow = windowForAnchor(selectedPage);
      pendingCorrectionRef.current = indexForPage(selectedPage, nextWindow);
      setPagerWindow(nextWindow);
    }
  }, [currentPageNumber, isIdle, pagerWindow, selectedPage]);

  // Turning the phone swaps every sheet for the other mode's canvas (the
  // slot keys carry the mode, so pages rebuild behind the veil). Readiness
  // from the old sheet says nothing about the new one, and the host veil
  // lifts when the centred page reports its new sheet painted.
  const veilPendingRef = useRef(false);
  const previousScrollPageRef = useRef(scrollPage);
  useEffect(() => {
    if (previousScrollPageRef.current === scrollPage) {
      return;
    }
    previousScrollPageRef.current = scrollPage;
    veilPendingRef.current = true;
    setReadyPages(new Set<number>());
    setOuterArmedFor(null);
  }, [scrollPage]);

  const hostPageRef = useRef(currentPageNumber);
  hostPageRef.current = currentPageNumber;
  const onCurrentPageRefitRef = useRef(onCurrentPageRefit);
  onCurrentPageRefitRef.current = onCurrentPageRefit;
  const markPageReady = useCallback((pageNumber: number) => {
    perfEnd(`page-${pageNumber}`, 'page ready (mount to painted)', `page ${pageNumber}`);
    if (pageNumber === hostPageRef.current) {
      perfEnd('reader-open', 'reader open to first page painted', `page ${pageNumber}`);
      if (veilPendingRef.current) {
        veilPendingRef.current = false;
        onCurrentPageRefitRef.current?.(false, 'host', true);
      }
    }
    setReadyPages((previous) => {
      if (previous.has(pageNumber)) {
        return previous;
      }
      const next = new Set(previous);
      next.add(pageNumber);
      return next;
    });
  }, []);

  // Keep the readiness window bounded to the mounted neighbours.
  useEffect(() => {
    setReadyPages((previous) => {
      const next = new Set<number>();
      for (const pageNumber of previous) {
        if (Math.abs(pageNumber - selectedPage) <= FORWARD_MOUNT_RADIUS) {
          next.add(pageNumber);
        }
      }
      return next.size === previous.size ? previous : next;
    });
  }, [selectedPage]);

  // Pages that have been allowed to mount. The outer pair is only started
  // once the current page and its neighbours are painted and the pager has
  // rested for a beat (see OUTER_MOUNT_DELAY_MS), so neither opening the
  // reader nor landing a turn is slowed by building extra pages; after that
  // a page stays mounted while it is inside the radius, so fast flipping
  // never tears one down mid-load.
  const startedRef = useRef<Set<number>>(new Set());
  const nearReady =
    readyPages.has(selectedPage) &&
    (!entriesRef.current.has(selectedPage - 1) || readyPages.has(selectedPage - 1)) &&
    (!entriesRef.current.has(selectedPage + 1) || readyPages.has(selectedPage + 1));
  useEffect(() => {
    if (!isIdle || !nearReady || outerArmedFor === selectedPage) {
      return undefined;
    }
    const timer = setTimeout(() => setOuterArmedFor(selectedPage), OUTER_MOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isIdle, nearReady, outerArmedFor, selectedPage]);

  const pageAnchor = useTourAnchor('reader-page');
  // The شعبة difference card is drawn inside the page's own WebView, so the tour
  // cannot put a hole on the card itself. It lights the page the card appears
  // on instead, which is where the reader's eye already is.
  const shubaWordAnchor = useTourAnchor('shuba-word');

  const selectedReady = readyPages.has(selectedPage);
  const [pendingVisible, setPendingVisible] = useState(false);
  useEffect(() => {
    if (selectedReady) {
      setPendingVisible(false);
      return undefined;
    }
    const timer = setTimeout(() => setPendingVisible(true), PENDING_INDICATOR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [selectedPage, selectedReady]);

  const renderSlot = (entry: CachedMushafPage): ReactElement => {
  const pageNumber = entry.page.pageNumber;
  const isCurrent = pageNumber === selectedPage;
  return (
    <PageSlot
      key={`${pageNumber}:${scrollPage ? 'scroll' : 'fit'}:${canvas.width}x${canvas.height}`}
      data={entry}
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
    const started = startedRef.current;
    for (const pageNumber of [...started]) {
      if (Math.abs(pageNumber - selectedPage) > FORWARD_MOUNT_RADIUS) {
        started.delete(pageNumber);
      }
    }
    const slots: ReactElement[] = [];
    for (let index = 0; index < pagerWindow.length; index += 1) {
      const pageNumber = pageForIndex(index, pagerWindow);
      const entry = entriesRef.current.get(pageNumber);
      const mount =
        entry !== undefined &&
        shouldMountPage(
          pageNumber,
          selectedPage,
          outerArmedFor === selectedPage,
          started.has(pageNumber) || readyPages.has(pageNumber),
          turnDirection,
          forwardArmedFor === selectedPage,
        );
      if (mount && entry) {
        started.add(pageNumber);
        slots.push(renderSlot(entry));
      } else {
        slots.push(
          <View
            key={`${pageNumber}:${scrollPage ? 'scroll' : 'fit'}`}
            style={[styles.placeholder, isDark ? styles.placeholderDark : styles.placeholderLight]}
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
        {pendingVisible ? (
          <View style={styles.pending} pointerEvents="none">
            <ActivityIndicator color={loadingColor} />
          </View>
        ) : null}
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
      {pendingVisible ? (
        // The pager keeps loading underneath, so the page is already laid out
        // by the time this disappears. Without it a jump to an unprepared
        // page would leave an empty box on screen.
        <View style={styles.pending} pointerEvents="none">
          <ActivityIndicator color={loadingColor} />
        </View>
      ) : null}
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
  const handleReady = useCallback(() => {
    onReady(pageNumber);
  }, [onReady, pageNumber]);
  useEffect(() => {
    perfStart(`page-${pageNumber}`);
  }, [pageNumber]);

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
        <View
          style={[
            styles.pageArea,
            {
              left: MUSHAF_FRAME_INSET_X,
              top: MUSHAF_FRAME_INSET_Y,
              width: canvas.width,
              height: canvas.height,
            },
            isDark ? styles.placeholderDark : styles.placeholderLight,
          ]}>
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
        </View>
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
  pending: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
