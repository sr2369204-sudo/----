/** How much of the chosen word audio has been fetched, for the settings card. */
export type WordAudioProgress = { done: number; total: number; failed: number };

/**
 * Share of the chosen words that is on the device, 0 to 1. A download with no
 * known total is 0 rather than an invented number.
 */
export function wordAudioRatio(progress: WordAudioProgress | null | undefined): number {
  const total = progress?.total ?? 0;
  const done = progress?.done ?? 0;
  if (!Number.isFinite(total) || !Number.isFinite(done) || total <= 0 || done <= 0) {
    return 0;
  }
  return Math.min(1, done / total);
}

/**
 * The ring's number. Anything fetched shows at least 1%, so the card never
 * reads 0% while words are arriving: one word out of 667 is 0.15%.
 */
export function wordAudioPercent(progress: WordAudioProgress | null | undefined): number {
  const ratio = wordAudioRatio(progress);
  if (ratio <= 0) {
    return 0;
  }
  return Math.max(1, Math.min(100, Math.round(ratio * 100)));
}
