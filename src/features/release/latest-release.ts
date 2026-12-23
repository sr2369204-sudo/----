/**
 * Pure helpers for the "latest APK" notice. No imports on purpose, so the node
 * tests can load this file directly.
 *
 * The app downloads `latest-release.json` from the repository (see
 * docs/releasing.md) and compares its version with the installed build.
 */

export type LatestRelease = {
  version: string;
  /** Main link. A direct .apk link is installed inside the app; a download page opens in the browser. */
  apkUrl: string;
  /** Opened in the browser if the main link is a page, or if the in-app download fails. */
  fallbackUrl: string;
  /**
   * Optional SHA-256 of the APK file, as 64 lowercase hex characters.
   * Parsing only validates the format; verifying the downloaded file against
   * it before opening the installer is still required (see docs/releasing.md).
   */
  sha256?: string;
};

/** Where the app looks for the newest APK. Raw file of the main branch. */
export const LATEST_RELEASE_URL =
  'https://raw.githubusercontent.com/sr2369204-sudo/----/main/latest-release.json';

/** Splits "1.0.12" into [1, 0, 12]. Returns null for anything that is not dotted numbers. */
export function parseVersion(value: unknown): number[] | null {
  if (typeof value !== 'string' || !/^\d+(\.\d+){0,3}$/.test(value.trim())) {
    return null;
  }
  return value.trim().split('.').map(Number);
}

/**
 * True when the link is the APK file itself (path ends in .apk), which the app can
 * download and install on its own. A download page such as MediaFire's
 * (".../mushaf.apk/file") is not, and is opened in the browser instead.
 */
export function isDirectApkLink(url: string): boolean {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.apk');
  } catch {
    return false;
  }
}

/** Negative when a < b, 0 when equal, positive when a > b. Null when either is not a version. */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) {
    return null;
  }
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

/**
 * Hosts a release link may point at. Exact names only, apart from MediaFire's
 * direct-download servers ("download1234.mediafire.com" and the like), which
 * are the hosts a direct MediaFire file link actually uses.
 *
 * Deliberately not allowed:
 * - Any other subdomain (api.github.com, raw.githubusercontent.com, ...):
 *   the release file only ever needs the two hosts above.
 * - objects.githubusercontent.com: GitHub redirects a stable
 *   github.com/.../releases/.../download link there at download time, so the
 *   JSON never needs to name it, and a signed objects URL copied into the
 *   JSON would expire and could point at any GitHub user's asset.
 *
 * A trusted host alone does not prove the file is ours — anyone can upload
 * to MediaFire or GitHub — which is why the sha256 field exists.
 */
const TRUSTED_HOSTS = new Set([
  'mediafire.com',
  'www.mediafire.com',
  'github.com',
  'www.github.com',
]);

function isTrustedHost(hostname: string): boolean {
  return TRUSTED_HOSTS.has(hostname) || /^download\d*\.mediafire\.com$/.test(hostname);
}

/**
 * True only for an https link on a trusted host, with no userinfo and no
 * non-standard port. The URL is really parsed, so look-alike hosts such as
 * "mediafire.com.evil.com" or "evilmediafire.com" do not slip through.
 */
function isTrustedReleaseUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  // Whitespace or a backslash inside the link only serves to confuse parsers.
  if (trimmed === '' || /[\s\\]/.test(trimmed)) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') {
    return false;
  }
  // No credentials in the link, not even an empty "@" in the authority.
  if (url.username !== '' || url.password !== '' || /^https:\/\/[^/?#]*@/i.test(trimmed)) {
    return false;
  }
  // The URL parser drops the default :443, so any port left is non-standard.
  if (url.port !== '') {
    return false;
  }
  return isTrustedHost(url.hostname);
}

/**
 * Accepts the downloaded JSON only when it has a real version, trusted https
 * links, and — if present — a well-formed sha256. Anything else rejects the
 * whole file rather than silently dropping the offending field.
 */
export function parseLatestRelease(value: unknown): LatestRelease | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { version, apkUrl, fallbackUrl, sha256 } = value as Record<string, unknown>;
  if (parseVersion(version) === null || !isTrustedReleaseUrl(apkUrl)) {
    return null;
  }
  // The fallback is optional in the file; without it the main link doubles as
  // the fallback. A fallback that is present but untrusted rejects the file.
  if (fallbackUrl !== undefined && !isTrustedReleaseUrl(fallbackUrl)) {
    return null;
  }
  const release: LatestRelease = {
    version: (version as string).trim(),
    apkUrl: apkUrl.trim(),
    fallbackUrl: fallbackUrl === undefined ? apkUrl.trim() : fallbackUrl.trim(),
  };
  // The fingerprint is optional until a real one is published; when present
  // it must be exactly 64 hex characters, normalised to lowercase.
  if (sha256 !== undefined) {
    if (typeof sha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(sha256.trim())) {
      return null;
    }
    release.sha256 = sha256.trim().toLowerCase();
  }
  return release;
}

/** True only when the newest APK is strictly newer than the installed build. */
export function isNewerRelease(installedVersion: string | null, latest: LatestRelease): boolean {
  if (installedVersion === null) {
    return false;
  }
  const result = compareVersions(latest.version, installedVersion);
  return result !== null && result > 0;
}

/**
 * How often the update banner may re-check after the app returns to the
 * foreground or its screen is focused again. The release file is tiny, but
 * focus changes can happen many times a minute while navigating, so checks
 * closer together than this reuse the previous result instead of fetching.
 */
export const RELEASE_CHECK_MIN_INTERVAL_MS = 10_000;

/** Backoff after consecutive failed release checks; then wait for the next focus/foreground. */
export const RELEASE_CHECK_RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const;

/**
 * True when a new release check may start. A check already in flight is never
 * duplicated, and ordinary focus/foreground triggers are throttled. A retry
 * (`force`) may bypass the throttle because its backoff already spaced it out,
 * but it still may not duplicate an in-flight check.
 */
export function shouldStartReleaseCheck({
  now,
  lastStartedAt,
  inFlight,
  force = false,
}: {
  now: number;
  lastStartedAt: number | null;
  inFlight: boolean;
  force?: boolean;
}): boolean {
  if (inFlight) {
    return false;
  }
  if (force || lastStartedAt === null) {
    return true;
  }
  return now - lastStartedAt >= RELEASE_CHECK_MIN_INTERVAL_MS;
}

/**
 * Delay before retrying after `failureCount` consecutive failures (1-based),
 * or null when the automatic retries are exhausted. The next foreground or
 * screen-focus trigger starts a fresh round.
 */
export function releaseCheckRetryDelay(failureCount: number): number | null {
  if (!Number.isInteger(failureCount) || failureCount < 1) {
    return null;
  }
  return RELEASE_CHECK_RETRY_DELAYS_MS[failureCount - 1] ?? null;
}
