/**
 * Quran Lab's TajweedFormer V4, heard through a page on our own origin.
 *
 * The SDK runs in a WebView because that is the only way in without a new
 * build: it is a browser SDK, the key is bound to an https origin, and the
 * engine and the model run inside a frame of Quran Lab's that the SDK opens on
 * the page. The page is served from `quranlab.mohamed-saeed.workers.dev`, the
 * origin the key was made for.
 *
 * What comes back is what the model heard, chunk by chunk. Comparing that with
 * the ayah on screen is ours: this hands the words to the session, which paints
 * them through the path the page already has.
 */
export const QURANLAB_PAGE = 'https://quranlab.mohamed-saeed.workers.dev/app/';

/** How many of the words just heard are handed to the session at once. */
export const HISTORY_WORDS = 6;

export type QuranLabStream = {
  readonly live: boolean;
  readonly windows: number;
  readonly words: number;
  readonly lastMs: number;
  readonly status: string;
  readonly error: string | null;
  /** The page has no key on this device yet: it has to be shown to take one. */
  readonly needsKey: boolean;
  attach(post: (js: string) => void): void;
  boot(passage: { surah: number; fromAyah: number; toAyah: number }): void;
  close(): void;
  handleMessage(raw: string): void;
};

type Post = (js: string) => void;

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toArabicDigits(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)]);
}

function wordsOf(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

export function createQuranLabStream(options: {
  onWords: (words: string[]) => void;
  /** Verdicts on the words of the page, from the comparison the page runs. */
  onMarks?: (marks: Array<{ surahNumber: number; ayahNumber: number; position: number; ok: boolean }>) => void;
  onStatus?: (status: string) => void;
  onKeyNeeded?: () => void;
  onKeySaved?: () => void;
}): QuranLabStream {
  let post: Post | null = null;
  let live = false;
  let chunks = 0;
  let wordCount = 0;
  let lastMs = 0;
  let status = 'بفتح صفحة المحرك';
  let error: string | null = null;
  let needsKey = false;
  let closed = false;
  let painted = 0;
  let startedAt = 0;
  const history: string[] = [];

  const setStatus = (line: string) => {
    status = line;
    options.onStatus?.(line);
  };

  return {
    get live() {
      return live;
    },
    get windows() {
      return chunks;
    },
    get words() {
      return wordCount;
    },
    get lastMs() {
      return lastMs;
    },
    get status() {
      return status;
    },
    get error() {
      return error;
    },
    get needsKey() {
      return needsKey;
    },
    attach(run: Post) {
      post = run;
    },
    boot(passage) {
      if (!post) return;
      needsKey = false;
      startedAt = Date.now();
      setStatus('بفتح صفحة المحرك');
      post(`window.qlStart&&window.qlStart(${JSON.stringify(passage)})`);
    },
    close() {
      closed = true;
      live = false;
      if (post) post('window.qlStop&&window.qlStop()');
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
        return;
      }
      if (type === 'need-key') {
        needsKey = true;
        setStatus('محتاج مفتاح Quran Lab مرة واحدة');
        options.onKeyNeeded?.();
        return;
      }
      if (type === 'key-ready' || type === 'key-saved') {
        needsKey = false;
        options.onKeySaved?.();
        return;
      }
      if (type === 'status' && typeof message.line === 'string') {
        setStatus(message.line);
        return;
      }
      if (type === 'err') {
        const code = typeof message.code === 'string' ? message.code : 'error';
        const text = typeof message.message === 'string' ? message.message : '';
        error = text || code;
        // The real reason, never a generic word: a spike that fails on the phone
        // has to say why, or the only way to find out is another build.
        setStatus(`المحرك وقف: ${(text || code).slice(0, 60)}`);
        return;
      }
      if (type === 'words') {
        const items = Array.isArray(message.items) ? (message.items as Array<Record<string, unknown>>) : [];
        const marks = items
          .map((item) => ({
            surahNumber: Number(item.s),
            ayahNumber: Number(item.a),
            position: Number(item.w),
            ok: item.ok === true,
          }))
          .filter((mark) => mark.surahNumber > 0 && mark.ayahNumber > 0 && mark.position > 0);
        if (marks.length > 0) {
          painted += marks.length;
          options.onMarks?.(marks);
        }
        return;
      }
      if (type === 'stats') {
        // The whole diagnostic on one line: whether the model is there, whether
        // the engine is producing chunks at all, whether any of them carry
        // words, and the last thing it heard. A screenshot then says exactly
        // where it stops.
        const model =
          message.model === 'ready'
            ? 'جاهز'
            : message.model === 'downloading'
              ? 'بينزل'
              : message.model === 'failed'
                ? 'فشل'
                : 'لسه';
        const events = typeof message.chunks === 'number' ? message.chunks : 0;
        const texts = typeof message.texts === 'number' ? message.texts : 0;
        const last = typeof message.last === 'string' ? message.last : '';
        void last;
        const note = typeof message.note === 'string' ? message.note : '';
        const total = typeof message.total === 'number' ? message.total : 0;
        const at = typeof message.at === 'number' ? message.at : 0;
        const ayah = typeof message.ayah === 'number' ? message.ayah : 0;
        const parts = [`الموديل: ${model}`];
        if (total > 0) {
          // Short, for him: which ayah is live, how far along it the comparison
          // has got, and how many words have been painted.
          if (ayah > 0) parts.push(`آية ${toArabicDigits(ayah)}`);
          parts.push(`الموضع: ${toArabicDigits(at)}/${toArabicDigits(total)}`);
          parts.push(`كلمات: ${toArabicDigits(painted)}`);
        } else {
          parts.push(`أحداث: ${toArabicDigits(events)}`);
          parts.push(`نص: ${toArabicDigits(texts)}`);
        }
        if (note) parts.push(note);
        setStatus(parts.join(' · '));
        return;
      }
      if (type !== 'chunk') return;
      live = true;
      const text = typeof message.text === 'string' ? message.text : '';
      const heard = wordsOf(text);
      if (heard.length === 0) return;
      chunks += 1;
      wordCount += heard.length;
      lastMs = startedAt > 0 ? Date.now() - startedAt : 0;
      for (const word of heard) {
        history.push(word);
        while (history.length > HISTORY_WORDS) history.shift();
      }
      if (closed) return;
      options.onWords([...history]);
    },
  };
}
