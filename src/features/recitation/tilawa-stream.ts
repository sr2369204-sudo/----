/**
 * Tilawa v2 on the phone, behind the same shape as the window stream.
 *
 * The engine runs in a WebView (see `tilawa-page.ts`); this is the app's side of
 * that conversation. Microphone audio goes in as base64 int16, positions come
 * back as `{surah, ayah, word}`, and each position is turned into the words it
 * covers so the session can paint them through the path it already has.
 *
 * The number the spike exists for is `latency`: the time from the audio of a
 * word reaching the WebView to that word being known, measured inside the page
 * where both timestamps live.
 */
import { getBundledAyahText } from '@/features/offline-data';

/** How many of the words just heard are handed to the session at once. */
export const HISTORY_WORDS = 6;

export type TilawaLatency = { count: number; median: number; worst: number };

export type TilawaStream = {
  /** True once the page has said the engine is running. */
  readonly live: boolean;
  /** Positions reported, and the words they named. */
  readonly windows: number;
  readonly words: number;
  /** The last measured word latency, in milliseconds. */
  readonly lastMs: number;
  readonly latency: TilawaLatency;
  /** What the page is doing, for the status line. */
  readonly status: string;
  readonly error: string | null;
  /** The WebView hands in the way to run code in it. */
  attach(post: (js: string) => void): void;
  /** Starts the engine for the passage on screen. */
  boot(passage: { surah: number; fromAyah: number; toAyah: number }): void;
  push(samples: Int16Array, sampleRate: number): void;
  close(): void;
  /** Everything the page posts back. */
  handleMessage(raw: string): void;
};

type Post = (js: string) => void;

/** Int16 samples as base64, the smallest text form the bridge carries. */
export function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[middle - 1] + sorted[middle]) / 2) : sorted[middle];
}

export function createTilawaStream(options: {
  onWords: (words: string[]) => void;
  onClose?: () => void;
  onStatus?: (status: string) => void;
  /** The words of an ayah, so a position can become the word the page shows. */
  ayahText?: (surah: number, ayah: number) => string | null;
}): TilawaStream {
  const ayahText = options.ayahText ?? getBundledAyahText;
  let post: Post | null = null;
  let live = false;
  let positions = 0;
  let wordCount = 0;
  let lastMs = 0;
  let status = 'تحميل الصفحة';
  let error: string | null = null;
  let closed = false;
  const latencies: number[] = [];
  const history: string[] = [];

  const setStatus = (line: string) => {
    status = line;
    options.onStatus?.(line);
  };

  const wordsAt = (surah: number, ayah: number, position: number): string[] => {
    const text = ayahText(surah, ayah);
    if (!text) return [];
    const words = text.split(/\s+/).filter((word) => word.length > 0);
    const word = words[position - 1];
    return word ? [word] : [];
  };

  return {
    get live() {
      return live;
    },
    get windows() {
      return positions;
    },
    get words() {
      return wordCount;
    },
    get lastMs() {
      return lastMs;
    },
    get latency(): TilawaLatency {
      return {
        count: latencies.length,
        median: median(latencies),
        worst: latencies.length === 0 ? 0 : Math.round(Math.max(...latencies)),
      };
    },
    get status() {
      return status;
    },
    get error() {
      return error;
    },
    attach(run: Post) {
      post = run;
    },
    boot(passage) {
      if (!post) return;
      setStatus('تشغيل المحرك');
      post(`window.__tilawaBoot&&window.__tilawaBoot(${JSON.stringify(passage)})`);
    },
    push(samples, sampleRate) {
      // Audio keeps going in before the engine is ready: the page holds it in
      // its queue, so the first seconds of a session are not lost to the load.
      if (closed || !post) return;
      void sampleRate;
      post(`window.__tilawaPush&&window.__tilawaPush("${int16ToBase64(samples)}")`);
    },
    close() {
      closed = true;
      live = false;
      if (post) post('window.__tilawaStop&&window.__tilawaStop()');
    },
    handleMessage(raw) {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = message.t;
      if (type === 'page') {
        setStatus('تحميل الصفحة');
        return;
      }
      if (type === 'status' && typeof message.line === 'string') {
        setStatus(message.line);
        return;
      }
      if (type === 'progress') {
        const fraction = typeof message.fraction === 'number' ? message.fraction : 0;
        // Which asset: the model is 24.7 MB and the reference index 8.5 MB, and
        // they fail in different ways.
        const which = message.stage === 'reference' ? 'الفهرس' : 'المحرك';
        setStatus(`تنزيل ${which} ${Math.round(fraction * 100)}%`);
        return;
      }
      if (type === 'ready') {
        live = true;
        setStatus(message.cached === true ? 'المحرك جاهز · من الكاش' : 'المحرك جاهز · نزّل');
        return;
      }
      if (type === 'err') {
        error = typeof message.message === 'string' ? message.message : 'خطأ';
        // The line carries the reason, short: a spike that fails on the phone
        // has to say why, or the only way to find out is another build.
        setStatus(`المحرك وقع: ${error.slice(0, 60)}`);
        options.onClose?.();
        return;
      }
      if (type === 'stopped') {
        live = false;
        return;
      }
      if (type !== 'pos') return;
      const surah = Number(message.s);
      const ayah = Number(message.a);
      const position = Number(message.w);
      if (!surah || !ayah || !position) return;
      positions += 1;
      const found = wordsAt(surah, ayah, position);
      if (found.length === 0) return;
      wordCount += found.length;
      if (typeof message.lat === 'number' && message.lat >= 0) {
        lastMs = Math.round(message.lat);
        latencies.push(message.lat);
        if (latencies.length > 500) latencies.shift();
      }
      history.push(found[0]);
      while (history.length > HISTORY_WORDS) history.shift();
      options.onWords([...history]);
    },
  };
}
