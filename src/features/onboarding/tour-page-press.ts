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

type Command = 'word-press' | 'shuba-word-press' | 'shuba-play';

const commands = new Set<(command: Command) => void>();

/** One channel for every page command the tour needs, so the page keeps one listener. */
export function onPageCommand(listener: (command: Command) => void): () => void {
  commands.add(listener);
  return () => {
    commands.delete(listener);
  };
}

function send(command: Command): void {
  commands.forEach((listener) => listener(command));
}

/** Ask the page to open the word menu on its first word. */
export function requestPageWordPress(): void {
  send('word-press');
}

/** Ask the page to open the شعبة difference card on a word that carries one. */
export function requestShubaWordPress(): void {
  send('shuba-word-press');
}

/** Ask the page to play the شعبة reading in the open difference card. */
export function requestShubaPlay(): void {
  send('shuba-play');
}
