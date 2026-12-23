/**
 * Pure helpers for the resumable APK update download. No imports on purpose,
 * so the node tests can load this file directly.
 *
 * The download itself is expo-file-system's DownloadTask (pause/savable/
 * fromSavable). What must survive the app being closed is the saved pause
 * state plus enough metadata to prove it belongs to the release currently
 * being offered — resuming a partial file for a different version or URL
 * would append bytes from one APK onto another.
 */

export type SavedApkDownload = {
  /** Release version the partial file belongs to, e.g. "1.5.0". */
  version: string;
  /** Direct APK URL the partial file was downloading from. */
  apkUrl: string;
  /** expo-file-system DownloadPauseState, persisted verbatim. */
  pauseState: {
    url: string;
    fileUri: string;
    isDirectory: boolean;
    headers?: Record<string, string>;
    resumeData?: string;
  };
  bytesWritten: number;
  totalBytes: number;
  /** True once the file finished downloading and only installation remains. */
  complete: boolean;
  updatedAt: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Parses the persisted JSON; anything malformed is treated as "no saved download". */
export function parseSavedApkDownload(value: unknown): SavedApkDownload | null {
  if (!isRecord(value) || !isRecord(value.pauseState)) {
    return null;
  }
  const { version, apkUrl, pauseState, bytesWritten, totalBytes, complete, updatedAt } = value;
  if (
    typeof version !== 'string' ||
    version.trim() === '' ||
    typeof apkUrl !== 'string' ||
    apkUrl.trim() === '' ||
    typeof pauseState.url !== 'string' ||
    typeof pauseState.fileUri !== 'string' ||
    typeof pauseState.isDirectory !== 'boolean' ||
    !isNonNegativeNumber(bytesWritten) ||
    !isNonNegativeNumber(totalBytes) ||
    typeof complete !== 'boolean' ||
    !isNonNegativeNumber(updatedAt)
  ) {
    return null;
  }
  if (
    pauseState.resumeData !== undefined &&
    (typeof pauseState.resumeData !== 'string' || pauseState.resumeData === '')
  ) {
    return null;
  }
  const headers = isRecord(pauseState.headers)
    ? Object.fromEntries(
        Object.entries(pauseState.headers).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : undefined;
  return {
    version: version.trim(),
    apkUrl: apkUrl.trim(),
    pauseState: {
      url: pauseState.url,
      fileUri: pauseState.fileUri,
      isDirectory: pauseState.isDirectory,
      ...(headers === undefined ? {} : { headers }),
      ...(pauseState.resumeData === undefined
        ? {}
        : { resumeData: pauseState.resumeData as string }),
    },
    bytesWritten,
    totalBytes,
    complete,
    updatedAt,
  };
}

/**
 * What to do with a saved download when the user asks for `release`:
 * - `install`: the file already finished; open the installer, no download.
 * - `resume`: a partial file for exactly this version+URL with resume data.
 * - `restart`: nothing usable (different release, no resume data, file gone).
 */
export function planApkDownload(
  saved: SavedApkDownload | null,
  release: { version: string; apkUrl: string },
  destinationExists: boolean,
  destinationSize: number,
): 'install' | 'resume' | 'restart' {
  if (
    saved === null ||
    saved.version !== release.version ||
    saved.apkUrl !== release.apkUrl ||
    saved.pauseState.url !== release.apkUrl ||
    saved.pauseState.isDirectory ||
    !destinationExists ||
    destinationSize <= 0
  ) {
    return 'restart';
  }
  if (saved.complete) {
    return 'install';
  }
  // Without saved resume data (app killed before a pause could be recorded)
  // the partial file itself is the resume point on Android: resume data is
  // just a byte offset, and the installer rewinds a safety margin from the
  // on-disk size. Only trust that when the total is known and not reached.
  if (saved.pauseState.resumeData) {
    return 'resume';
  }
  return saved.totalBytes > destinationSize ? 'resume' : 'restart';
}

/** Progress fraction 0..1, or null when the total size is unknown. */
export function apkDownloadProgress(bytesWritten: number, totalBytes: number): number | null {
  if (!isNonNegativeNumber(bytesWritten) || !isNonNegativeNumber(totalBytes) || totalBytes <= 0) {
    return null;
  }
  return Math.min(1, bytesWritten / totalBytes);
}

/**
 * Percent label for the banner, e.g. "٦٨٪" rendered with Western digits as
 * "68٪" — the percent sign after the number so RTL layout cannot flip it to
 * the front the way "٪68" appeared in the old banner.
 */
export function formatDownloadPercent(progress: number | null): string | null {
  if (progress === null || !Number.isFinite(progress)) {
    return null;
  }
  const percent = Math.max(0, Math.min(100, Math.round(progress * 100)));
  return `${percent}٪`;
}

/** Human size in MB with one decimal, e.g. "113.5 من 166.6 ميجا". */
export function formatDownloadSize(bytesWritten: number, totalBytes: number): string | null {
  if (!isNonNegativeNumber(bytesWritten) || !isNonNegativeNumber(totalBytes) || totalBytes <= 0) {
    return null;
  }
  const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);
  return `${mb(bytesWritten)} من ${mb(totalBytes)} ميجا`;
}
