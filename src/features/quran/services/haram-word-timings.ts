import type { AyahWordTiming } from './content-provider';

/**
 * The prayer recordings of the Haram by ماهر المعيقلي, offered as a reciter.
 * A prayer carries part of a surah, not a whole one, so an ayah plays from
 * whichever of the recordings holds it: `haram-word-timings-data.ts` maps every
 * ayah to one recording and its span there, chosen as the most complete
 * recitation of that ayah, then the newest prayer.
 *
 * Ayat no recording carries are absent from the table, so they have nothing to
 * play.
 */
export const HARAM_RECORDING = {
  name: 'ماهر المعيقلي (الحرم)',
  style: 'حفص عن عاصم · صلوات الحرم · ٦٦ سورة من ١١٤',
};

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

/** One ayah of a surah and where it plays inside its own recording. */
export type HaramAyahSlice = {
  ayahNumber: number;
  /** The recording that holds this ayah. */
  url: string;
  startMs: number;
  endMs: number;
  words: AyahWordTiming[];
};

/**
 * The ayat of one surah that the recordings carry, in order, each with the
 * file it plays from. The big table is loaded the first time this reciter
 * plays, so a reader on any other reciter never pays for it.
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
    const words: AyahWordTiming[] = [];
    for (let index = 4; index + 1 < entry.length; index += 2) {
      words.push({ position: (index - 4) / 2 + 1, startMs: entry[index], endMs: entry[index + 1] });
    }
    slices.push({ ayahNumber, url: recording[0], startMs, endMs, words });
  }
  return slices;
}
