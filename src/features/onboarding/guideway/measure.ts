import type { RefObject } from 'react';
import type { View, ScrollViewInstance, FlatList } from 'react-native';
import type { TargetRect } from './types';
import { resolveScrollOffset, type ScrollAlign } from './scroll';

/**
 * Measure a target in window coordinates, New-Architecture-safe.
 *
 * Uses the host instance's `measureInWindow` (the coordinate space our in-root
 * overlay also lives in). Deliberately NOT `findNodeHandle` + `UIManager.measure`
 * (deprecated, mis-fires under Fabric) and NOT the Reanimated worklet `measure()`
 * for the initial read (it can SIGSEGV on Android before the view is attached).
 *
 * Resolves null for a missing/unmounted/zero-size target so callers can skip or
 * retry rather than freeze.
 */
export function measureTarget(
  ref: RefObject<View | null> | undefined | null,
  timeoutMs = 250
): Promise<TargetRect | null> {
  return new Promise((resolve) => {
    const node = ref?.current as
      | { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void }
      | null
      | undefined;

    if (!node || typeof node.measureInWindow !== 'function') {
      resolve(null);
      return;
    }

    // A host view that never calls back (not attached, mid-teardown, or a node the
    // native side quietly drops) must not hang the measurement. A promise that
    // never settles meant the spotlight never appeared AND the tour stayed active
    // with no card on it, which reads as a frozen screen with no way forward.
    let settled = false;
    const finish = (rect: TargetRect | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(rect);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);

    try {
      node.measureInWindow((x, y, width, height) => {
        if (!isFinite(x) || !isFinite(y) || (width === 0 && height === 0)) {
          finish(null);
          return;
        }
        finish({ x, y, width, height });
      });
    } catch {
      finish(null);
    }
  });
}

/**
 * Measure until the target holds still.
 *
 * A single read races the screen: a Stack push, a list scroll, or a card that
 * lays out one frame late all produce a rect that is either missing or about to
 * move, which showed up on device as a spotlight that sat above or below the
 * thing it was pointing at, or never appeared at all. So read repeatedly and
 * only trust a rect that came back twice in a row; give up after `attempts`.
 */
export function measureStable(
  ref: RefObject<View | null> | undefined | null,
  options: { attempts?: number; interval?: number } = {}
): Promise<TargetRect | null> {
  const attempts = options.attempts ?? 20;
  const interval = options.interval ?? 70;
  return new Promise((resolve) => {
    let previous: TargetRect | null = null;
    let count = 0;
    const same = (a: TargetRect, b: TargetRect) =>
      Math.abs(a.x - b.x) < 0.5 &&
      Math.abs(a.y - b.y) < 0.5 &&
      Math.abs(a.width - b.width) < 0.5 &&
      Math.abs(a.height - b.height) < 0.5;
    const tick = () => {
      void measureTarget(ref).then((rect) => {
        count += 1;
        if (rect) {
          if (previous && same(previous, rect)) {
            resolve(rect);
            return;
          }
          previous = rect;
        }
        if (count >= attempts) {
          resolve(previous);
          return;
        }
        setTimeout(tick, interval);
      });
    };
    tick();
  });
}

/** Expand a measured rect by uniform padding (used to size the cutout). */
export function padRect(rect: TargetRect, padding: number): TargetRect {
  return {
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  };
}

/**
 * Scroll a target into view inside its container, then resolve. Measures the target's
 * offset within the scroll content (`measureLayout`, New-Architecture-safe) and scrolls
 * there via `resolveScrollOffset`. Supports ScrollView (`scrollTo`) and FlatList
 * (`scrollToOffset`). Resolves immediately if it can't measure or scroll.
 */
export function scrollTargetIntoView(
  targetRef: RefObject<View | null>,
  scrollRef: RefObject<ScrollViewInstance | FlatList<unknown> | null>,
  viewportHeight: number,
  options: { index?: number; align?: ScrollAlign } = {}
): Promise<void> {
  return new Promise((resolve) => {
    // RN ref methods (measureLayout/getNativeScrollRef/scrollTo/scrollToIndex) aren't typed.
    const scroller = scrollRef.current as any;
    if (!scroller) {
      resolve();
      return;
    }
    const { index, align = 'center' } = options;

    // Virtualized list with a known index: let the list scroll to the item. The item may not
    // be rendered yet (so it can't be measured) - FlatList resolves the layout internally.
    if (index != null && typeof scroller.scrollToIndex === 'function') {
      try {
        scroller.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      } catch {
        // scrollToIndex can throw for a far item without getItemLayout; ignore and let the
        // post-scroll measure read wherever the list landed.
      }
      resolve();
      return;
    }

    // ScrollView / already-rendered path: measure the target within the content, scroll there.
    const target = targetRef.current as any;
    if (!target || typeof target.measureLayout !== 'function') {
      resolve();
      return;
    }
    // Fabric's measureLayout needs a ref to a native component, not a numeric node handle,
    // so prefer getNativeScrollRef(); fall back to getScrollableNode() on the old architecture.
    const relativeTo =
      typeof scroller.getNativeScrollRef === 'function'
        ? scroller.getNativeScrollRef()
        : typeof scroller.getScrollableNode === 'function'
          ? scroller.getScrollableNode()
          : scroller;
    const done = () => resolve();
    target.measureLayout(
      relativeTo,
      (_x: number, top: number, _w: number, height: number) => {
        const y = resolveScrollOffset({
          targetTop: top,
          targetHeight: height,
          viewportHeight,
          currentScroll: 0,
          align,
        });
        if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ y, animated: true });
        else if (typeof scroller.scrollToOffset === 'function')
          scroller.scrollToOffset({ offset: y, animated: true });
        done();
      },
      done
    );
  });
}
