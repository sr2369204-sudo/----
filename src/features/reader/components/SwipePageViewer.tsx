import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import type { Highlight } from '@/features/annotations/types';
import { useTourAnchor } from '@/features/onboarding';
import type { CachedMushafPage } from '@/features/reader/services/mushaf-page-cache';
import type { RefitOrigin } from '@/features/reader/components/rotationTurn';
import { resolvePagePull, resolvePageTurnIntent } from '@/features/reader/services/page-turn';
import { perfEnd, perfStart } from '@/features/reader/services/reader-perf';
import {
  MUSHAF_FRAME_INSET_X,
  MUSHAF_FRAME_INSET_Y,
  MushafFrame,
} from './MushafFrame';
import {
  MushafPageViewer,
  type ElementRect,
  type PageTurnDirection,
  type Tasmi3Reveal,
  type TopicBand,
} from './MushafPageViewer';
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
  /** Fired when a tap on the page misses every word and ayah. */
  onBackgroundPress: () => void;
  /**
   * Fired once the strip has finished turning. The page number is the prepared
   * page it turned to, so the host commits exactly what is already on screen
   * instead of guessing from its own still-loading data.
   */
  onPageTurn: (targetPageNumber: number) => void;
  onInteractionError: (message: string) => void;
  /** Tint of the indicator shown until the centred page has finished painting. */
  loadingColor?: string;
  /**
   * Fired by the centred page when it starts and finishes laying itself out
   * again after its box changed size, so the host can cover the work.
   */
  onCurrentPageRefit?: (refitting: boolean, origin: RefitOrigin, didLayout: boolean) => void;
  /** A host request to lay the centred page out again after the phone turned. */
  listenForRelayout?: boolean;
};

const SWIPE_DISTANCE_RATIO = 0.18;
const ANIMATION_DURATION_MS = 300;
const CANCEL_DURATION_MS = 180;
/**
 * The mounted window is the current page, its two direct neighbours and, once
 * those are painted, one more page on each side. A turn lands on an already
 * painted page, and after it the next page is usually painted too, so flipping
 * several pages quickly does not wait for a new page to be built each time.
 */
const WINDOW_RADIUS = 2;
/**
 * How long the strip must rest on a page before the outer pair (±2) is
 * mounted. Building a page means building its whole document on the JS thread
 * and parsing, laying out, and painting it in a new WebView; starting that the
 * moment a turn lands puts the work inside the next gesture. The direct
 * neighbours are always mounted at once, so a turn is never blocked by this:
 * after one turn the page beyond is a direct neighbour and mounts immediately,
 * and the outer page behind it only starts once the strip has settled.
 */
const OUTER_MOUNT_DELAY_MS = 400;

/**
 * Width of a printed mushaf page relative to its height. Upright the page
 * fills the whole slot; held sideways the slot is far wider than it is tall,
 * and a page stretched to that shape would be a wide empty frame around a
 * column of text. So the frame keeps the page's own shape instead.
 */
const PAGE_ASPECT = 0.63;

/** The gold frame around one page, centred in a slot of this size. */
function pageFrameSize(slotWidth: number, slotHeight: number, scrollPage: boolean) {
  if (scrollPage) {
    return { width: Math.max(0, slotWidth), height: Math.max(0, slotHeight) };
  }
  const innerHeight = Math.max(0, slotHeight - MUSHAF_FRAME_INSET_Y * 2);
  const innerWidth = Math.max(0, slotWidth - MUSHAF_FRAME_INSET_X * 2);
  const pageWidth = Math.min(innerWidth, Math.round(innerHeight * PAGE_ASPECT));
  return {
    width: pageWidth + MUSHAF_FRAME_INSET_X * 2,
    height: innerHeight + MUSHAF_FRAME_INSET_Y * 2,
  };
}

export const SwipePageViewer = memo(function SwipePageViewer({
  currentPage,
  prevPage,
  nextPage,
  prev2Page = null,
  next2Page = null,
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
  tasmi3Reveal = null,
  onWordPress,
  onAyahPress,
  onBackgroundPress,
  onPageTurn,
  onInteractionError,
  loadingColor,
  onCurrentPageRefit,
  listenForRelayout,
}: SwipePageViewerProps) {
  const [containerWidth, setContainerWidth] = useState(0);
  const containerWidthRef = useRef(0);
  const [readyPages, setReadyPages] = useState<ReadonlySet<number>>(() => new Set<number>());

  const currentPageNumber = currentPage.page.pageNumber;
  const hasPrevNeighbour = prevPage !== null && prevPage.page.pageNumber === currentPageNumber - 1;
  const hasNextNeighbour = nextPage !== null && nextPage.page.pageNumber === currentPageNumber + 1;
  const canGoPrev = hasPrevNeighbour && readyPages.has(currentPageNumber - 1);
  const canGoNext = hasNextNeighbour && readyPages.has(currentPageNumber + 1);

  // Horizontal offset of the whole strip, in pixels. Zero at rest.
  const pull = useSharedValue(0);
  // Page number currently centred in the strip, kept on the UI thread so a
  // committed turn can re-centre the strip in the same frame (no visible jump).
  const rowIndex = useSharedValue(currentPageNumber);
  const isTransitioning = useSharedValue(false);
  const canGoPrevOnUi = useSharedValue(false);
  const canGoNextOnUi = useSharedValue(false);

  useEffect(() => {
    canGoPrevOnUi.value = canGoPrev;
  }, [canGoPrev, canGoPrevOnUi]);
  useEffect(() => {
    canGoNextOnUi.value = canGoNext;
  }, [canGoNext, canGoNextOnUi]);

  const committedPageRef = useRef(currentPageNumber);
  // The page the strip rests on right now, updated the moment a turn is
  // committed and whenever the host moves the reader somewhere else.
  const restingPageRef = useRef(currentPageNumber);
  const onPageTurnRef = useRef(onPageTurn);
  onPageTurnRef.current = onPageTurn;

  const commitTurn = useCallback((pageNumber: number) => {
    perfEnd('page-turn', 'page-turn animation', `to page ${pageNumber}`);
    restingPageRef.current = pageNumber;
    onPageTurnRef.current(pageNumber);
  }, []);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width <= 0 || Math.abs(width - containerWidthRef.current) <= 1) {
      return;
    }
    containerWidthRef.current = width;
    setContainerWidth(width);
  }, []);

  const markPageReady = useCallback((pageNumber: number) => {
    perfEnd(`page-${pageNumber}`, 'page ready (mount to painted)', `page ${pageNumber}`);
    if (pageNumber === committedPageRef.current) {
      perfEnd('reader-open', 'reader open to first page painted', `page ${pageNumber}`);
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

  const resetPosition = useCallback(() => {
    pull.value = withTiming(0, {
      duration: CANCEL_DURATION_MS,
      easing: Easing.out(Easing.quad),
    });
  }, [pull]);

  const completeSwipe = useCallback(
    (dx: number, vx: number) => {
      if (isTransitioning.value) {
        return;
      }
      const width = containerWidthRef.current;
      if (width <= 0) {
        return;
      }
      if (!Number.isFinite(dx) || !Number.isFinite(vx)) {
        resetPosition();
        return;
      }
      const distanceThreshold = Math.max(50, width * SWIPE_DISTANCE_RATIO);
      const intent = resolvePageTurnIntent(dx, vx, distanceThreshold);

      // The destination is the neighbour that is currently mounted and painted,
      // never a page number computed from data that may still be loading. A
      // swipe can therefore only ever land on a page that is already there.
      const target: { direction: PageTurnDirection; pageNumber: number } | null =
        intent === 'next' && canGoNextOnUi.value && nextPage !== null
          ? { direction: 'next', pageNumber: nextPage.page.pageNumber }
          : intent === 'previous' && canGoPrevOnUi.value && prevPage !== null
            ? { direction: 'previous', pageNumber: prevPage.page.pageNumber }
            : null;

      if (!target) {
        resetPosition();
        return;
      }
      // A repeat of a turn the host has not adopted yet would slide the strip
      // against itself, so the page it already rests on is a hard edge.
      if (target.pageNumber === restingPageRef.current) {
        resetPosition();
        return;
      }

      perfStart('page-turn');
      isTransitioning.value = true;
      pull.value = withTiming(
        target.direction === 'next' ? width : -width,
        { duration: ANIMATION_DURATION_MS, easing: Easing.out(Easing.cubic) },
        (finished) => {
          'worklet';
          if (!finished) {
            isTransitioning.value = false;
            return;
          }
          // The turn belongs to the strip from the moment the gesture is
          // accepted, so it re-centres on the destination in the same frame the
          // animation ends. The destination is already laid out, and every slot
          // moves by exactly one width, so this is invisible: it only stops the
          // strip from depending on the host confirming the turn in time.
          rowIndex.value = target.pageNumber;
          pull.value = 0;
          isTransitioning.value = false;
          runOnJS(commitTurn)(target.pageNumber);
        },
      );
    },
    [
      canGoNextOnUi,
      canGoPrevOnUi,
      commitTurn,
      isTransitioning,
      nextPage,
      prevPage,
      pull,
      resetPosition,
      rowIndex,
    ],
  );

  // A page the strip did not turn to itself (opening the reader, the page index,
  // a bookmark) is adopted here. Its layout is pinned on the UI thread so the
  // incoming page is already in place on the first visible frame.
  useEffect(() => {
    if (committedPageRef.current === currentPageNumber) {
      return;
    }
    committedPageRef.current = currentPageNumber;
    restingPageRef.current = currentPageNumber;
    runOnUI((target: number) => {
      'worklet';
      cancelAnimation(pull);
      rowIndex.value = target;
      pull.value = 0;
      isTransitioning.value = false;
    })(currentPageNumber);
    // Keep the readiness window bounded to the mounted neighbours.
    setReadyPages((previous) => {
      const window = new Set<number>();
      for (let offset = -WINDOW_RADIUS; offset <= WINDOW_RADIUS; offset += 1) {
        window.add(currentPageNumber + offset);
      }
      const next = new Set<number>();
      for (const pageNumber of previous) {
        if (window.has(pageNumber)) {
          next.add(pageNumber);
        }
      }
      return next.size === previous.size ? previous : next;
    });
  }, [currentPageNumber, isTransitioning, pull, rowIndex]);

  // Pages that have been allowed to mount. The outer pair is only started once
  // the current page and its neighbours are painted and the strip has rested
  // for a beat (see OUTER_MOUNT_DELAY_MS), so neither opening the reader nor
  // landing a turn is slowed by building extra pages; after that a page stays
  // mounted while it is inside the window, so fast flipping never tears one
  // down mid-load.
  const startedRef = useRef<Set<number>>(new Set());
  const nearReady =
    readyPages.has(currentPageNumber) &&
    (!hasPrevNeighbour || readyPages.has(currentPageNumber - 1)) &&
    (!hasNextNeighbour || readyPages.has(currentPageNumber + 1));
  const [outerArmedFor, setOuterArmedFor] = useState<number | null>(null);
  useEffect(() => {
    if (!nearReady || outerArmedFor === currentPageNumber) {
      return undefined;
    }
    const timer = setTimeout(() => setOuterArmedFor(currentPageNumber), OUTER_MOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentPageNumber, nearReady, outerArmedFor]);
  const pages = useMemo(() => {
    const started = startedRef.current;
    const candidates: [CachedMushafPage | null, number][] = [
      [prev2Page, currentPageNumber - 2],
      [hasPrevNeighbour ? prevPage : null, currentPageNumber - 1],
      [currentPage, currentPageNumber],
      [hasNextNeighbour ? nextPage : null, currentPageNumber + 1],
      [next2Page, currentPageNumber + 2],
    ];
    const window: CachedMushafPage[] = [];
    for (const [entry, pageNumber] of candidates) {
      if (!entry || entry.page.pageNumber !== pageNumber) {
        continue;
      }
      const near = Math.abs(pageNumber - currentPageNumber) <= 1;
      if (
        near ||
        outerArmedFor === currentPageNumber ||
        started.has(pageNumber) ||
        readyPages.has(pageNumber)
      ) {
        started.add(pageNumber);
        window.push(entry);
      }
    }
    for (const pageNumber of [...started]) {
      if (Math.abs(pageNumber - currentPageNumber) > WINDOW_RADIUS) {
        started.delete(pageNumber);
      }
    }
    return window;
  }, [
    currentPage,
    currentPageNumber,
    hasNextNeighbour,
    hasPrevNeighbour,
    next2Page,
    nextPage,
    outerArmedFor,
    prev2Page,
    prevPage,
    readyPages,
  ]);

  // Memoised: a fresh gesture object on every render makes the detector
  // re-register the native handler, and this screen re-renders on every audio
  // status tick while a recitation runs.
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-25, 25])
        .onStart(() => {
          'worklet';
          if (isTransitioning.value) return;
        })
        .onUpdate((event) => {
          'worklet';
          if (isTransitioning.value) return;

          pull.value = resolvePagePull(
            event.translationX,
            canGoNextOnUi.value,
            canGoPrevOnUi.value,
          );
        })
        .onEnd((event) => {
          'worklet';
          if (isTransitioning.value) return;
          runOnJS(completeSwipe)(event.translationX, event.velocityX);
        }),
    [canGoNextOnUi, canGoPrevOnUi, completeSwipe, isTransitioning, pull],
  );

  const handleWebPanStart = useCallback(() => {
    // Reserved for parity with the native gesture; state is handled in onEnd.
  }, []);

  const handleWebPanUpdate = useCallback(
    (dx: number) => {
      if (isTransitioning.value) {
        return;
      }
      pull.value = resolvePagePull(dx, canGoNextOnUi.value, canGoPrevOnUi.value);
    },
    [canGoNextOnUi, canGoPrevOnUi, isTransitioning, pull],
  );

  const handleWebPanEnd = useCallback(
    (dx: number, vx: number) => {
      completeSwipe(dx, vx);
    },
    [completeSwipe],
  );

  const handleWebPanCancel = useCallback(() => {
    if (isTransitioning.value) {
      return;
    }
    resetPosition();
  }, [isTransitioning, resetPosition]);

  const currentPageReady = readyPages.has(currentPageNumber);

  const pageAnchor = useTourAnchor('reader-page');
  // The شعبة difference card is drawn inside the page's own WebView, so the tour
  // cannot put a hole on the card itself. It lights the page the card appears
  // on instead, which is where the reader's eye already is.
  const shubaWordAnchor = useTourAnchor('shuba-word');

  return (
    <View ref={pageAnchor} collapsable={false} style={styles.container} onLayout={onLayout}>
      <View
        ref={shubaWordAnchor}
        collapsable={false}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <GestureDetector gesture={panGesture}>
        <Animated.View style={styles.strip}>
          {containerWidth > 0
            ? pages.map((entry) => {
                const pageNumber = entry.page.pageNumber;
                const isCurrent = pageNumber === currentPageNumber;
                return (
                  <PageSlot
                    key={pageNumber}
                    data={entry}
                    width={containerWidth}
                    rowIndex={rowIndex}
                    pull={pull}
                    fontSize={fontSize}
                    scrollPage={scrollPage}
                    markerScale={markerScale}
                    showTajweed={showTajweed}
                    showShubaDiff={showShubaDiff}
                    cardWordAudio={isCurrent ? cardWordAudio : null}
                    onCardWordAudioPress={onCardWordAudioPress}
                    onCardWordAudioStop={onCardWordAudioStop}
                    isDark={isDark}
                    highlights={isCurrent ? highlights : NO_HIGHLIGHTS}
                    selectedElementIds={isCurrent ? selectedElementIds : null}
                    topicBands={isCurrent ? topicBands : NO_TOPIC_BANDS}
                    // Keep the memorisation mask on preloaded neighbours too,
                    // so a page is blurred before it becomes visible after a swipe.
                    hiddenAyahIds={hiddenAyahIds}
                    tasmi3Active={tasmi3Active}
                    activeAyahId={isCurrent ? activeAyahId : null}
                    activeWordId={isCurrent ? activeWordId : null}
                    recitationFocus={isCurrent ? recitationFocus : false}
                    tasmi3Reveal={isCurrent ? tasmi3Reveal : null}
                    isInteractive={isCurrent}
                    onWordPress={onWordPress}
                    onAyahPress={onAyahPress}
                    onBackgroundPress={isCurrent ? onBackgroundPress : undefined}
                    onInteractionError={onInteractionError}
                    onReady={markPageReady}
                    onRefitChange={isCurrent ? onCurrentPageRefit : undefined}
                    listenForRelayout={isCurrent}
                    onPanStart={isCurrent ? handleWebPanStart : undefined}
                    onPanUpdate={isCurrent ? handleWebPanUpdate : undefined}
                    onPanEnd={isCurrent ? handleWebPanEnd : undefined}
                    onPanCancel={isCurrent ? handleWebPanCancel : undefined}
                  />
                );
              })
            : null}
        </Animated.View>
      </GestureDetector>
      {containerWidth > 0 && !currentPageReady ? (
        // The strip keeps loading underneath, so the page is already laid out by
        // the time this disappears. Without it an external jump to an unprepared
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
  width: number;
  rowIndex: SharedValue<number>;
  pull: SharedValue<number>;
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
  tasmi3Reveal: Tasmi3Reveal[] | null;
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
  onRefitChange?: (refitting: boolean, origin: RefitOrigin, didLayout: boolean) => void;
  listenForRelayout?: boolean;
  onPanStart?: (x: number, y: number) => void;
  onPanUpdate?: (dx: number, dy: number) => void;
  onPanEnd?: (dx: number, vx: number) => void;
  onPanCancel?: () => void;
};

/**
 * A single pre-rendered mushaf page. The component is keyed by page number for
 * its whole lifetime, so sliding the strip never reloads a WebView.
 */
const PageSlot = memo(function PageSlot({
  data,
  width,
  rowIndex,
  pull,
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
  tasmi3Reveal,
  isInteractive,
  onWordPress,
  onAyahPress,
  onBackgroundPress,
  onInteractionError,
  onReady,
  onRefitChange,
  listenForRelayout,
  onPanStart,
  onPanUpdate,
  onPanEnd,
  onPanCancel,
}: PageSlotProps) {
  const pageNumber = data.page.pageNumber;
  // Page turn: the page slides as before, and also tilts around its vertical
  // axis and shrinks a little while it moves, with a shadow that deepens as it
  // leaves, so the turn reads as a page and not a flat slide.
  const slotStyle = useAnimatedStyle(() => {
    const offset = (rowIndex.value - pageNumber) * width + pull.value;
    const progress = Math.max(-1, Math.min(1, offset / Math.max(1, width)));
    const distance = Math.abs(progress);
    return {
      transform: [
        { perspective: 1400 },
        { translateX: offset },
        { rotateY: `${progress * -24}deg` },
        { scale: 1 - distance * 0.05 },
      ],
    };
  });
  const shadowStyle = useAnimatedStyle(() => {
    const offset = (rowIndex.value - pageNumber) * width + pull.value;
    return { opacity: Math.min(1, Math.abs(offset) / Math.max(1, width)) * 0.32 };
  });
  const handleReady = useCallback(() => {
    onReady(pageNumber);
  }, [onReady, pageNumber]);
  useEffect(() => {
    perfStart(`page-${pageNumber}`);
  }, [pageNumber]);
  const [slotSize, setSlotSize] = useState({ width: 0, height: 0 });
  const onSlotLayout = useCallback((event: LayoutChangeEvent) => {
    const { width: layoutWidth, height: layoutHeight } = event.nativeEvent.layout;
    const next = { width: Math.round(layoutWidth), height: Math.round(layoutHeight) };
    setSlotSize((previous) =>
      previous.width === next.width && previous.height === next.height ? previous : next,
    );
  }, []);
  const frame = pageFrameSize(slotSize.width || width, slotSize.height, scrollPage);

  return (
    <Animated.View
      style={[styles.slot, { width }, slotStyle]}
      onLayout={onSlotLayout}
      pointerEvents={isInteractive ? 'auto' : 'none'}>
      <View style={[styles.frame, frame]}>
      <MushafFrame width={frame.width} height={frame.height} isDark={isDark} />
      <View style={styles.pageArea}>
      <MushafPageViewer
        page={data.page}
        fonts={data}
        fontSize={fontSize}
        scrollPage={scrollPage}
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
        tasmi3Reveal={tasmi3Reveal}
        onWordPress={onWordPress}
        onAyahPress={onAyahPress}
        onBackgroundPress={onBackgroundPress}
        onInteractionError={onInteractionError}
        onReady={handleReady}
        onRefitChange={onRefitChange}
        listenForRelayout={listenForRelayout}
        onPanStart={onPanStart}
        onPanUpdate={onPanUpdate}
        onPanEnd={onPanEnd}
        onPanCancel={onPanCancel}
      />
      </View>
      <Animated.View pointerEvents="none" style={[styles.shadow, shadowStyle]} />
      </View>
    </Animated.View>
  );
});

const NO_HIGHLIGHTS: Highlight[] = [];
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
  strip: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  slot: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    position: 'relative',
  },
  pageArea: {
    flex: 1,
    marginHorizontal: MUSHAF_FRAME_INSET_X,
    marginVertical: MUSHAF_FRAME_INSET_Y,
    overflow: 'hidden',
  },
  shadow: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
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
