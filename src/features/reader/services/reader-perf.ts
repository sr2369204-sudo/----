/**
 * Small timing log for the reader. It only measures: how long the reader takes
 * to show its first page, how long a page turn takes to land, and (reported by
 * the page itself) how long a scroll runs before it settles. Entries go to the
 * console (`[reader-perf]`) and the last ones are kept in memory so they can
 * be read back while debugging.
 *
 * Development only: in a production build every entry point is a no-op, so
 * nothing is logged, timed, or retained on a reader's phone (READER-37).
 */
export type ReaderPerfEntry = { label: string; ms: number; detail?: string; at: number };

const MAX_ENTRIES = 60;
const entries: ReaderPerfEntry[] = [];
/**
 * Start times per key, oldest first. The same key can be started again before
 * the previous attempt ends (a neighbour page mounting while a turn is still
 * being timed), so marks queue instead of overwriting each other.
 */
const marks = new Map<string, number[]>();

function isDev(): boolean {
  return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function perfStart(key: string): void {
  if (!isDev()) {
    return;
  }
  const queue = marks.get(key);
  if (queue) {
    queue.push(now());
  } else {
    marks.set(key, [now()]);
  }
}

/** Records a duration measured elsewhere (e.g. inside the page's WebView). */
export function perfRecord(label: string, ms: number, detail?: string): number | null {
  if (!isDev() || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  const rounded = Math.round(ms);
  entries.push({ label, ms: rounded, detail, at: Date.now() });
  if (entries.length > MAX_ENTRIES) {
    entries.shift();
  }
  console.log(`[reader-perf] ${label}: ${rounded} ms${detail ? ` (${detail})` : ''}`);
  return rounded;
}

/**
 * Records the time since the oldest unmatched `perfStart(key)`; calls with no
 * matching start are ignored.
 */
export function perfEnd(key: string, label: string, detail?: string): number | null {
  if (!isDev()) {
    return null;
  }
  const queue = marks.get(key);
  const start = queue?.shift();
  if (start === undefined) {
    return null;
  }
  if (queue && queue.length === 0) {
    marks.delete(key);
  }
  return perfRecord(label, now() - start, detail);
}

export function getReaderPerfLog(): readonly ReaderPerfEntry[] {
  return entries;
}
