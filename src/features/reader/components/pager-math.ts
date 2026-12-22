/**
 * Pure index/window arithmetic for the native mushaf pager.
 *
 * Direction contract (unchanged from the previous custom strip): the pager
 * children are page numbers in ascending order and the pager itself is laid
 * out right-to-left, so the first child sits on the right, the next page
 * (current + 1) is the child to its left, and a rightward swipe turns to the
 * next page — as in a printed mushaf. In index terms the next page is always
 * `index + 1`; only its physical side is mirrored by the RTL layout.
 *
 * The child list is a fixed window of page slots around an anchor page, not
 * just the mounted neighbours. A native pager anchors its position by child
 * index, so rebuilding the list around every landed page would shift every
 * index and need a corrective jump after each turn. With a wide window the
 * list only changes when the reader nears its edge or jumps somewhere else,
 * and the pages that actually mount a WebView stay the current page and its
 * neighbours (see `shouldMountPage`).
 */

export const TOTAL_PAGES = 604;

/** Slots on each side of the anchor page in the fixed child window. */
export const PAGER_WINDOW_RADIUS = 25;

/**
 * Recentre the window once the resting page comes this close to a window
 * edge, while there is still room to keep turning in that direction.
 */
export const PAGER_RECENTER_MARGIN = 5;

/** Pages either side of the resting page that may mount a WebView at rest. */
export const MOUNT_RADIUS = 2;

/**
 * How far ahead of the resting page a WebView may mount in the direction the
 * reader is turning. Fast consecutive turns outrun the outer pair: the page
 * two ahead only started building after a rest, so the second quick turn
 * landed on a page still painting and showed a loading spinner. Mounting
 * three ahead in the turn direction keeps the next landing page painted
 * (see shouldMountPage).
 */
export const FORWARD_MOUNT_RADIUS = 3;

/** Direction of travel through the mushaf: +1 forward, -1 back, 0 unknown. */
export type TurnDirection = -1 | 0 | 1;

export type PagerWindow = {
  /** First page number in the child list. */
  startPage: number;
  /** Number of child slots; page numbers run consecutively from startPage. */
  length: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The fixed window anchored on a page, clamped to the mushaf's ends. */
export function windowForAnchor(
  anchorPage: number,
  radius: number = PAGER_WINDOW_RADIUS,
  totalPages: number = TOTAL_PAGES,
): PagerWindow {
  const length = Math.min(totalPages, radius * 2 + 1);
  const startPage = clamp(anchorPage - radius, 1, Math.max(1, totalPages - length + 1));
  return { startPage, length };
}

export function indexForPage(pageNumber: number, window: PagerWindow): number {
  return pageNumber - window.startPage;
}

export function pageForIndex(index: number, window: PagerWindow): number {
  return window.startPage + index;
}

export function windowContains(pageNumber: number, window: PagerWindow): boolean {
  const index = indexForPage(pageNumber, window);
  return index >= 0 && index < window.length;
}

/**
 * Whether the window should be re-anchored on the resting page. Near a
 * window edge there would soon be no slot to turn into; at the mushaf's own
 * first/last page the window already reaches the end, so recentring would
 * rebuild the same list for nothing.
 */
export function needsRecenter(
  restingPage: number,
  window: PagerWindow,
  margin: number = PAGER_RECENTER_MARGIN,
  totalPages: number = TOTAL_PAGES,
): boolean {
  if (!windowContains(restingPage, window)) {
    return true;
  }
  const index = indexForPage(restingPage, window);
  const nearStart = index < margin && window.startPage > 1;
  const nearEnd = index > window.length - 1 - margin && window.startPage + window.length - 1 < totalPages;
  return nearStart || nearEnd;
}

export type PagerSyncPlan =
  | { action: 'none' }
  | { action: 'jump'; targetIndex: number }
  | { action: 'recenter-jump'; window: PagerWindow; targetIndex: number };

/**
 * How to reconcile the pager with a page the host moved to on its own
 * (opening the reader, the page index, a bookmark, recitation advancing).
 * A page the pager already rests on needs nothing — that is the host
 * adopting a turn the pager reported. Anything else is an instant jump,
 * re-anchoring the window first when the target is outside it or too close
 * to its edge to keep turning from there.
 */
export function planHostSync(
  hostPage: number,
  restingPage: number,
  window: PagerWindow,
): PagerSyncPlan {
  if (hostPage === restingPage) {
    return { action: 'none' };
  }
  if (needsRecenter(hostPage, window)) {
    const nextWindow = windowForAnchor(hostPage);
    return {
      action: 'recenter-jump',
      window: nextWindow,
      targetIndex: indexForPage(hostPage, nextWindow),
    };
  }
  return { action: 'jump', targetIndex: indexForPage(hostPage, window) };
}

/**
 * Whether a page slot mounts its WebView.
 *
 * The window is anchored on both the resting page and the page the pager
 * is travelling to (`targetPage`, reported the moment a turn starts, long
 * before it settles): fast consecutive turns used to outrun a window
 * anchored only on the resting page, because the resting page does not
 * move until the pager is idle, so the third quick turn landed on an
 * empty placeholder. Around each anchor the two direct neighbours mount,
 * plus one extra page three ahead in the turn direction once the landing
 * frame has painted.
 *
 * More live documents than the old four is safe now because a page that
 * has not finished painting is never shown: its slot displays the stored
 * picture of the page (see page-snapshot) and the WebView appears only
 * once fully painted, so tile pressure can delay a document but can no
 * longer paint half a page or a white sheet in front of the reader.
 */
export function shouldMountPage(
  pageNumber: number,
  restingPage: number,
  outerArmed: boolean,
  alreadyStarted: boolean,
  direction: TurnDirection = 0,
  forwardArmed: boolean = true,
  targetPage: number = restingPage,
): boolean {
  for (const anchor of [restingPage, targetPage]) {
    const offset = pageNumber - anchor;
    const distance = Math.abs(offset);
    if (distance <= MOUNT_RADIUS) {
      return true;
    }
    const ahead = direction !== 0 && Math.sign(offset) === direction;
    if (ahead && distance === FORWARD_MOUNT_RADIUS) {
      // The one extra page ahead builds before it is needed, so another
      // quick turn lands on a painted page — but a page that has not
      // started yet only joins once the landing frame has painted
      // (`forwardArmed`), because building a whole WebView document in
      // the settle commit stole that frame. `outerArmed` also qualifies.
      return forwardArmed || outerArmed || alreadyStarted;
    }
  }
  return false;
}

export type SettleState = {
  /** Page the pager rests on and the host was last told about. */
  restingPage: number;
  /** Page reported selected but not yet confirmed at rest, if any. */
  pendingPage: number | null;
  /** Whether the pager is currently at rest. */
  idle: boolean;
};

export type SettleEvent =
  | { type: 'selected'; pageNumber: number }
  | { type: 'scroll-state'; idle: boolean };

/**
 * Settle bookkeeping: the host is told about a new page exactly once, when
 * the pager has come to rest on it. Platforms disagree on ordering — Android
 * reports the selected page as it settles, iOS can report it as the slide
 * starts and can report idle before the selection — so a selection is held
 * pending until idle, and a selection that arrives while already idle (a
 * programmatic jump, or idle reported first) settles immediately. Dragging
 * back to the resting page, or the initial selection report, notifies
 * nothing.
 */
export function reduceSettle(
  state: SettleState,
  event: SettleEvent,
): { state: SettleState; notifyPage: number | null } {
  let { restingPage, pendingPage, idle } = state;
  if (event.type === 'selected') {
    pendingPage = event.pageNumber;
  } else {
    idle = event.idle;
  }
  let notifyPage: number | null = null;
  if (idle && pendingPage !== null) {
    if (pendingPage !== restingPage) {
      restingPage = pendingPage;
      notifyPage = pendingPage;
    }
    pendingPage = null;
  }
  return { state: { restingPage, pendingPage, idle }, notifyPage };
}
