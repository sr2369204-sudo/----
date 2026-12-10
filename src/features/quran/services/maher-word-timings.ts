import type { AyahTimeSpan, AyahWordTiming } from './content-provider';

/**
 * The murattal of ماهر المعيقلي, the whole mushaf as one file per surah, served
 * from the app's own bucket under `maher/001.mp3` … `maher/114.mp3`.
 *
 * The files came from everyayah.com, which is where the recording is published,
 * and the credits screen says so. Its word spans were measured on these exact
 * files, so the reciter plays them and nothing else.
 */
export const MAHER_RECORDING = {
  /** The id this reciter takes in the timed-reciter list. */
  timingId: 903,
  name: 'ماهر المعيقلي',
  style: 'حفص عن عاصم · مرتل · تسجيل everyayah',
  /** The files are named `001.mp3` … `114.mp3`, one per surah. */
  folder: 'https://pub-68b93951043e414c8170c0b135f09879.r2.dev/maher',
};

/** The words of one ayah, in recitation order, in ms from the surah's start. */
function wordsOfAyah(flat: readonly number[]): AyahWordTiming[] {
  const words: AyahWordTiming[] = [];
  for (let index = 1; index + 1 < flat.length; index += 2) {
    words.push({ position: (index - 1) / 2 + 1, startMs: flat[index], endMs: flat[index + 1] });
  }
  return words;
}

/**
 * The word spans of one surah, keyed `سورة:آية` the way the reader asks for
 * them. The big table is loaded the first time a surah of this reciter plays,
 * so a reader on any other reciter never pays for it.
 */
export async function loadMaherWordTimings(
  surahNumber: number,
): Promise<Map<string, AyahWordTiming[]>> {
  const { MAHER_WORD_TIMINGS_MS } = await import('./maher-word-timings-data.ts');
  const surah = MAHER_WORD_TIMINGS_MS[surahNumber - 1];
  const timings = new Map<string, AyahWordTiming[]>();
  if (!surah) {
    return timings;
  }
  for (const ayah of surah) {
    const ayahNumber = ayah[0];
    const words = wordsOfAyah(ayah);
    if (words.length > 0) {
      timings.set(`${surahNumber}:${ayahNumber}`, words);
    }
  }
  return timings;
}

/**
 * Where each ayah of one surah starts and ends inside the file: from its first
 * word to its last.
 */
export async function loadMaherAyahSpans(surahNumber: number): Promise<AyahTimeSpan[]> {
  const { MAHER_WORD_TIMINGS_MS } = await import('./maher-word-timings-data.ts');
  const surah = MAHER_WORD_TIMINGS_MS[surahNumber - 1];
  const spans: AyahTimeSpan[] = [];
  if (!surah) {
    return spans;
  }
  for (const ayah of surah) {
    const words = wordsOfAyah(ayah);
    if (words.length === 0) {
      continue;
    }
    spans.push({
      ayahNumber: ayah[0],
      startMs: words[0].startMs,
      endMs: words[words.length - 1].endMs,
    });
  }
  return spans;
}
