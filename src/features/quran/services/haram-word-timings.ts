import type { AyahWordTiming } from './content-provider';

/**
 * The prayer recordings of the Haram by ماهر المعيقلي, offered as a reciter.
 *
 * A prayer is one long file holding several ayat, and streaming it straight
 * into the player never started on the phone. So every ayah the recordings
 * carry was cut out of its prayer into a small clip of its own, and the clips
 * are served from the app's own bucket: an ayah now plays the way every other
 * ayah-sized reciter plays, one short file, from its first sound.
 *
 * `haram-word-timings-data.ts` still holds where each ayah sat inside its
 * prayer, which is what the clips were cut from and where the word spans come
 * from. Ayat no recording carries are absent from the table.
 */
export const HARAM_RECORDING = {
  name: 'ماهر المعيقلي (الحرم)',
  style: 'حفص عن عاصم · صلوات الحرم · ٦٦ سورة من ١١٤',
};

/** Where the clip of each ayah is served from: one file per ayah. */
export const HARAM_CLIP_BASE_URL =
  'https://pub-68b93951043e414c8170c0b135f09879.r2.dev/haram-clips';

/**
 * Silence kept ahead of the ayah inside its clip, so a cut never lands on the
 * first letter. The word spans are moved by the same amount, so every word
 * still lines up with the sound it belongs to.
 */
export const HARAM_CLIP_LEAD_MS = 150;

/** The clip of one ayah: `haram-clips/001-001.mp3` and so on. */
export function haramClipUrl(surahNumber: number, ayahNumber: number): string {
  const surah = String(surahNumber).padStart(3, '0');
  const ayah = String(ayahNumber).padStart(3, '0');
  return `${HARAM_CLIP_BASE_URL}/${surah}-${ayah}.mp3`;
}

/**
 * The surahs the prayers carry, ascending. The 165 recordings cover part of the
 * mushaf, not all of it: 66 surahs out of 114, and a surah that is not here has
 * nothing to play at all. Kept as its own small list so the reader can grey a
 * surah out without loading the whole table of ayat; a test holds it to the
 * table it is derived from.
 */
export const HARAM_COVERED_SURAHS: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 32, 33, 39, 40,
  41, 46, 47, 49, 50, 51, 53, 56, 59, 61, 66, 69, 70, 71, 75, 76, 78, 79, 80, 82, 85, 86, 87, 88, 89,
  90, 91, 92, 93, 95, 99, 101, 102, 104, 106, 107, 108, 110, 112,
];

const coveredSurahSet = new Set(HARAM_COVERED_SURAHS);

/** True when at least one ayah of the surah has a recording. */
export function isHaramSurahCovered(surahNumber: number): boolean {
  return coveredSurahSet.has(surahNumber);
}

/** The surahs the prayers never reach, ascending. */
export const HARAM_UNCOVERED_SURAHS: readonly number[] = Array.from(
  { length: 114 },
  (_, index) => index + 1,
).filter((surahNumber) => !coveredSurahSet.has(surahNumber));

/** One ayah of a surah: its own clip, and where it sits inside that clip. */
export type HaramAyahSlice = {
  ayahNumber: number;
  /** The clip of this ayah alone. */
  url: string;
  /** Where the ayah starts and ends inside the clip, after the lead silence. */
  startMs: number;
  endMs: number;
  words: AyahWordTiming[];
};

/**
 * The ayat of one surah that the recordings carry, in order, each with its own
 * clip and its word spans moved to that clip's timeline. The big table is
 * loaded the first time this reciter plays, so a reader on any other reciter
 * never pays for it.
 */
export async function loadHaramSurah(surahNumber: number): Promise<HaramAyahSlice[]> {
  const { HARAM_AYAT, HARAM_RECORDINGS } = await import('./haram-word-timings-data.ts');
  const surah = HARAM_AYAT[surahNumber - 1];
  if (!surah) {
    return [];
  }
  const slices: HaramAyahSlice[] = [];
  for (const entry of surah) {
    const [ayahNumber, recordingIndex, startMs, endMs] = entry;
    const recording = HARAM_RECORDINGS[recordingIndex];
    if (!recording) {
      continue;
    }
    // The clip starts the lead silence before the ayah, so every time in the
    // table moves back by that much and lands on the clip's own timeline.
    const clipStartMs = Math.max(0, startMs - HARAM_CLIP_LEAD_MS);
    const words: AyahWordTiming[] = [];
    for (let index = 4; index + 1 < entry.length; index += 2) {
      words.push({
        position: (index - 4) / 2 + 1,
        startMs: entry[index] - clipStartMs,
        endMs: entry[index + 1] - clipStartMs,
      });
    }
    slices.push({
      ayahNumber,
      url: haramClipUrl(surahNumber, ayahNumber),
      startMs: startMs - clipStartMs,
      endMs: endMs - clipStartMs,
      words,
    });
  }
  return slices;
}
