/**
 * Which reading of a word a listen press asked for, and the name the reader
 * uses to track one sound at a time.
 *
 * The key carries the reading, so the حفص and شعبة buttons of one card are two
 * separate sounds: pressing one never lights the other.
 */

export type CardWordReading = 'hafs' | 'shuba';

/** The word a listen press asked for: its place in the mushaf, not its sound. */
export type CardWordAudioTarget = {
  reading: CardWordReading;
  surahNumber: number;
  ayahNumber: number;
  position: number;
};

export function cardWordKey(target: CardWordAudioTarget): string {
  return `${target.reading}:${target.surahNumber}:${target.ayahNumber}:${target.position}`;
}
