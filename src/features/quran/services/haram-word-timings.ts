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
  style: 'حفص عن عاصم · صلوات الحرم',
};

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
