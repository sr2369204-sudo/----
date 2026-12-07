/**
 * Progress of one recitation file being fetched. The download callback reports
 * bytes rather than a percentage, so the ratio is worked out here once and the
 * ring and the player both read the same number.
 */
export type TrackDownloadProgress = {
  receivedBytes: number;
  expectedBytes: number;
  /** 0–1, or null while the server has not said how large the file is. */
  ratio: number | null;
};

/**
 * Normalises what the download reports. A server that sends no length reports
 * `0` (or a negative value); that is an unknown size, not an empty file, so the
 * ratio stays null and the ring sweeps instead of pretending to fill.
 */
export function trackDownloadProgress(
  receivedBytes: number,
  expectedBytes: number,
): TrackDownloadProgress {
  const received = Number.isFinite(receivedBytes) && receivedBytes > 0 ? receivedBytes : 0;
  const expected = Number.isFinite(expectedBytes) && expectedBytes > 0 ? expectedBytes : 0;
  return {
    receivedBytes: received,
    expectedBytes: expected,
    ratio: expected > 0 ? Math.min(1, received / expected) : null,
  };
}

/** The number the ring prints: a whole 0–100, or null while the size is unknown. */
export function downloadPercent(progress: TrackDownloadProgress | null): number | null {
  if (!progress || progress.ratio === null) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(progress.ratio * 100)));
}

/**
 * Whether a resolved track is already a file on the device. A stored track is
 * played straight from disk, so nothing is fetched and no ring is shown.
 */
export function isStoredTrackUri(uri: string): boolean {
  return uri.startsWith('file:');
}
