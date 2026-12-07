import type { Rewayah } from '@/features/quran/services/content-provider';

/**
 * حفص is the reading the app opens on: a fresh install, and any stored value the
 * app cannot read, lands here. شعبة is only ever entered by choosing it.
 */
export const DEFAULT_REWAYAH: Rewayah = 'hafs';

/**
 * The reading the app opens on. A stored value the app understands wins, so a
 * reader who chose شعبة keeps it; nothing stored, or something unrecognised,
 * opens on حفص.
 */
export function resolveSavedRewayah(saved: string | null | undefined): Rewayah {
  return saved === 'hafs' || saved === 'shubah' ? saved : DEFAULT_REWAYAH;
}
