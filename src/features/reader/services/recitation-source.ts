/**
 * Where a recitation file is actually fetched from, and how it is cut up.
 *
 * archive.org answers a download link with a redirect to one of its storage
 * nodes, and the nodes differ by a factor of three in speed. A twenty-megabyte
 * surah on a mobile line is also too large to restart from zero every time it
 * drops, so the same place tells us the file's size and whether the server can
 * hand out byte ranges.
 */

import { mirrorUrlFor } from '../../quran/services/recitation-mirror.ts';

const ARCHIVE_DOWNLOAD_PREFIX = 'https://archive.org/download/';
const METADATA_TIMEOUT_MS = 6_000;
const PROBE_TIMEOUT_MS = 4_000;
/** One 128 KB range is enough to tell a fast node from a slow one. */
const PROBE_BYTES = 131_072;
/** Below this a file is fetched in one go: probing would cost more than it saves. */
const PROBE_MIN_FILE_BYTES = 8 * 1024 * 1024;
/** Bytes asked for per request when a file is fetched in pieces. */
export const CHUNK_BYTES = 1_048_576;

export type ResolvedSource = {
  url: string;
  /** 0 when the item's metadata did not say. */
  sizeBytes: number;
};

type ArchiveFile = { name?: string; size?: string };
type ArchiveMetadata = {
  server?: string;
  d1?: string;
  d2?: string;
  dir?: string;
  workable_servers?: string[];
  files?: ArchiveFile[];
};

const sourceCache = new Map<string, ResolvedSource>();

/** Splits a known file size into the byte ranges the download asks for. */
export function planChunks(totalBytes: number, chunkBytes: number = CHUNK_BYTES): { start: number; end: number }[] {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isFinite(chunkBytes) || chunkBytes <= 0) {
    return [];
  }
  const chunks: { start: number; end: number }[] = [];
  for (let start = 0; start < totalBytes; start += chunkBytes) {
    chunks.push({ start, end: Math.min(start + chunkBytes, totalBytes) - 1 });
  }
  return chunks;
}

/** The quickest candidate that actually answered, or null when none did. */
export function pickFastest(
  candidates: readonly { url: string; milliseconds: number }[],
): string | null {
  let best: { url: string; milliseconds: number } | null = null;
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.milliseconds) || candidate.milliseconds < 0) {
      continue;
    }
    if (best === null || candidate.milliseconds < best.milliseconds) {
      best = candidate;
    }
  }
  return best ? best.url : null;
}

/** How fast the bytes are arriving, as a line a person can read. */
export function formatRate(bytesPerSecond: number | null): string | null {
  if (bytesPerSecond === null || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return null;
  }
  const kilobytes = bytesPerSecond / 1024;
  if (kilobytes < 100) {
    return `${Math.max(1, Math.round(kilobytes))} كيلوبايت/ث`;
  }
  return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} ميجابايت/ث`;
}

/** Arabic counts a unit four ways; a line that says "3 دقيقة" reads wrong. */
function arabicUnit(count: number, one: string, two: string, few: string, many: string): string {
  if (count === 1) {
    return one;
  }
  if (count === 2) {
    return two;
  }
  return count >= 3 && count <= 10 ? `${count} ${few}` : `${count} ${many}`;
}

function arabicMinutes(minutes: number): string {
  return arabicUnit(minutes, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة');
}

/** How much longer the file needs, as a line a person can read. */
export function formatEta(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const whole = Math.round(seconds);
  if (whole < 60) {
    return `باقي ${arabicUnit(whole, 'ثانية', 'ثانيتان', 'ثوانٍ', 'ثانية')}`;
  }
  const minutes = Math.round(whole / 60);
  if (minutes < 60) {
    return `باقي ${arabicMinutes(minutes)}`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hourPart = arabicUnit(hours, 'ساعة', 'ساعتان', 'ساعات', 'ساعة');
  return rest > 0 ? `باقي ${hourPart} و${arabicMinutes(rest)}` : `باقي ${hourPart}`;
}

/** Speed and time left from the bytes seen so far, or nulls while it is unknown. */
export function estimateTransfer(
  receivedBytes: number,
  expectedBytes: number,
  bytesPerSecond: number | null,
): { rate: string | null; eta: string | null } {
  const rate = formatRate(bytesPerSecond);
  if (bytesPerSecond === null || bytesPerSecond <= 0 || expectedBytes <= 0) {
    return { rate, eta: null };
  }
  const remaining = expectedBytes - receivedBytes;
  if (remaining <= 0) {
    return { rate, eta: null };
  }
  return { rate, eta: formatEta(remaining / bytesPerSecond) };
}

function archiveItemOf(url: string): { item: string; fileName: string } | null {
  if (!url.startsWith(ARCHIVE_DOWNLOAD_PREFIX)) {
    return null;
  }
  const rest = url.slice(ARCHIVE_DOWNLOAD_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) {
    return null;
  }
  return { item: rest.slice(0, slash), fileName: rest.slice(slash + 1) };
}

async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, milliseconds: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** How long one 128 KB range takes to arrive from a candidate server. */
async function timeCandidate(url: string): Promise<number | null> {
  const started = Date.now();
  try {
    const response = await withTimeout(
      (signal) =>
        fetch(url, {
          headers: { Range: `bytes=0-${PROBE_BYTES - 1}` },
          signal,
        }),
      PROBE_TIMEOUT_MS,
    );
    // A server that refuses the range still answered, so it can be used; it is
    // simply not preferred over one that hands out bytes quickly.
    if (response.status !== 206 && response.status !== 200) {
      return null;
    }
    await response.arrayBuffer();
    return Date.now() - started;
  } catch {
    return null;
  }
}

async function readMetadata(item: string): Promise<ArchiveMetadata | null> {
  try {
    const response = await withTimeout(
      (signal) => fetch(`https://archive.org/metadata/${item}`, { signal }),
      METADATA_TIMEOUT_MS,
    );
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as ArchiveMetadata;
  } catch {
    return null;
  }
}

/**
 * The URL worth downloading from: the item's own nodes are timed against the
 * one the redirect picks, and the quickest wins. Anything that cannot be
 * checked falls back to the link the app already had, so a probe never breaks
 * a download.
 */
export async function resolveSource(url: string): Promise<ResolvedSource> {
  const cached = sourceCache.get(url);
  if (cached) {
    return cached;
  }
  const fallback: ResolvedSource = { url, sizeBytes: 0 };
  const archive = archiveItemOf(url);
  if (!archive) {
    sourceCache.set(url, fallback);
    return fallback;
  }
  const metadata = await readMetadata(archive.item);
  if (!metadata) {
    const mirror = mirrorUrlFor(url);
    if (!mirror) {
      sourceCache.set(url, fallback);
      return fallback;
    }
    // No metadata to compare against, but the mirror can still be checked.
    const mirrorTime = await timeCandidate(mirror);
    const answer = mirrorTime !== null ? { url: mirror, sizeBytes: 0 } : fallback;
    sourceCache.set(url, answer);
    return answer;
  }
  const fileName = decodeURIComponent(archive.fileName);
  const listed = metadata.files?.find((file) => file.name === fileName);
  const sizeBytes = listed?.size ? Number(listed.size) : 0;
  const resolved: ResolvedSource = {
    url,
    sizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0,
  };
  if (resolved.sizeBytes > 0 && resolved.sizeBytes < PROBE_MIN_FILE_BYTES) {
    // Small files arrive quickly from wherever they come, so the mirror is used
    // when there is one and archive.org otherwise.
    const small = { url: mirrorUrlFor(url) ?? url, sizeBytes: resolved.sizeBytes };
    sourceCache.set(url, small);
    return small;
  }
  const dir = metadata.dir ?? '';
  const hosts = new Set<string>();
  for (const host of [metadata.server, metadata.d1, metadata.d2, ...(metadata.workable_servers ?? [])]) {
    if (host) {
      hosts.add(host);
    }
  }
  // The mirror, when one is configured, is timed against archive.org's own
  // nodes: the quickest answer wins, and a mirror that does not answer simply
  // drops out and archive.org carries the download.
  const candidates = new Set<string>([url]);
  const mirror = mirrorUrlFor(url);
  if (mirror) {
    candidates.add(mirror);
  }
  for (const host of hosts) {
    candidates.add(`https://${host}${dir}/${archive.fileName}`);
  }
  const timed: { url: string; milliseconds: number }[] = [];
  const results = await Promise.all(
    [...candidates].map(async (candidate) => ({ url: candidate, milliseconds: await timeCandidate(candidate) })),
  );
  for (const result of results) {
    if (result.milliseconds !== null) {
      timed.push({ url: result.url, milliseconds: result.milliseconds });
    }
  }
  const fastest = pickFastest(timed);
  const answer: ResolvedSource = { url: fastest ?? url, sizeBytes: resolved.sizeBytes };
  sourceCache.set(url, answer);
  return answer;
}

/** What one byte-range request said about the server and the file. */
export type RangeProbe = {
  supportsRanges: boolean;
  sizeBytes: number;
};

/** Asks for a single byte, and reads the size and range support out of the reply. */
export async function probeRange(url: string): Promise<RangeProbe> {
  try {
    const response = await withTimeout(
      (signal) => fetch(url, { headers: { Range: 'bytes=0-0' }, signal }),
      PROBE_TIMEOUT_MS,
    );
    const contentRange = response.headers.get('content-range') ?? '';
    const total = /\/(\d+)\s*$/.exec(contentRange);
    const length = Number(response.headers.get('content-length') ?? '0');
    try {
      await response.arrayBuffer();
    } catch {
      // The headers already answered the question.
    }
    return {
      supportsRanges: response.status === 206,
      sizeBytes: total ? Number(total[1]) : Number.isFinite(length) ? length : 0,
    };
  } catch {
    return { supportsRanges: false, sizeBytes: 0 };
  }
}

/** Only used by tests, and by a fresh screen after a cancel. */
export function clearSourceCache(): void {
  sourceCache.clear();
}
