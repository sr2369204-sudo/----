/**
 * Where the recitation audio is fetched from besides archive.org.
 *
 * archive.org is slow for some listeners, so the same files can be mirrored to
 * a host that is quicker to reach. Nothing here is switched on until a host is
 * chosen: with no mirror configured every URL stays exactly what it was, and
 * archive.org remains the source and the fallback.
 */

const ARCHIVE_DOWNLOAD_PREFIX = 'https://archive.org/download/';
/** The whole Barqi mushaf lives in this one archive.org item. */
const BARQI_ITEM = '002-1446';

/**
 * A stable name for one archive.org file on the mirror: the Barqi surahs by
 * number, the Haram prayers by their own folder and file name.
 */
export function archiveItemKey(archiveUrl: string): string | null {
  if (!archiveUrl.startsWith(ARCHIVE_DOWNLOAD_PREFIX)) {
    return null;
  }
  const rest = archiveUrl.slice(ARCHIVE_DOWNLOAD_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) {
    return null;
  }
  const item = rest.slice(0, slash);
  let fileName: string;
  try {
    fileName = decodeURIComponent(rest.slice(slash + 1));
  } catch {
    return null;
  }
  if (item === BARQI_ITEM) {
    // Every Barqi file starts with its three-digit surah number: "040 سورة…"
    // and the plain "002.mp3" alike.
    const surah = /^(\d{3})(?:\D|$)/.exec(fileName);
    return surah ? `barqi/${surah[1]}.mp3` : null;
  }
  return `haram/${item}/${fileName}`;
}

/** A key with no slashes, for hosts that take flat file names. */
export function flattenKey(key: string): string {
  return key.replace(/\//g, '__');
}

export type MirrorResolver = (archiveUrl: string) => string | null;

let resolver: MirrorResolver | null = null;

/** Points the app at a mirror, or back at archive.org alone with null. */
export function setMirrorResolver(next: MirrorResolver | null): void {
  resolver = next;
}

/** The mirror URL for one archive.org file, or null when there is no mirror. */
export function mirrorUrlFor(archiveUrl: string): string | null {
  return resolver ? resolver(archiveUrl) : null;
}

/** The URL to try first for a file: the mirror when there is one. */
export function preferMirror(url: string): string {
  return mirrorUrlFor(url) ?? url;
}

/** A mirror that serves the keys as paths under one base, like an R2 bucket. */
export function baseMirrorResolver(baseUrl: string): MirrorResolver {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return (archiveUrl) => {
    const key = archiveItemKey(archiveUrl);
    return key ? `${base}${key}` : null;
  };
}

/** A mirror that serves each file as a flat asset of one release. */
export function githubMirrorResolver(owner: string, repo: string, tag: string): MirrorResolver {
  return (archiveUrl) => {
    const key = archiveItemKey(archiveUrl);
    return key
      ? `https://github.com/${owner}/${repo}/releases/download/${tag}/${flattenKey(key)}`
      : null;
  };
}

/**
 * The mirror in use. Set this once the audio is uploaded; until then the app
 * behaves as it does today and downloads straight from archive.org.
 */
export const CONFIGURED_MIRROR:
  | { kind: 'base'; baseUrl: string }
  | { kind: 'github'; owner: string; repo: string; tag: string }
  | null = {
  kind: 'base',
  // The same recordings, mirrored to a Cloudflare R2 bucket on the user's own
  // free account. archive.org stays the fallback, so a mirror that is down or
  // slow costs nothing but the time it takes to notice.
  baseUrl: 'https://pub-68b93951043e414c8170c0b135f09879.r2.dev',
};

export function configuredMirrorResolver(): MirrorResolver | null {
  if (!CONFIGURED_MIRROR) {
    return null;
  }
  return CONFIGURED_MIRROR.kind === 'base'
    ? baseMirrorResolver(CONFIGURED_MIRROR.baseUrl)
    : githubMirrorResolver(CONFIGURED_MIRROR.owner, CONFIGURED_MIRROR.repo, CONFIGURED_MIRROR.tag);
}

setMirrorResolver(configuredMirrorResolver());
