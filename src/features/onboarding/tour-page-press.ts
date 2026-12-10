/**
 * The tour's way of opening the reader's word menu.
 *
 * The mushaf page is a WebView that owns its own hit testing, so nothing in the
 * host can press a word: the page has to report the press itself. The tour asks
 * for that through this one-way request, the page answers by running the same
 * `emitSelection` path a real long press runs, and the host's ordinary handler
 * takes over from there. Nothing here decides what a selection is; it only asks
 * for one.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onPageWordPressRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestPageWordPress(): void {
  listeners.forEach((listener) => listener());
}
