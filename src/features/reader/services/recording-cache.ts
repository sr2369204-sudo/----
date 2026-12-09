import type { RecitationTrack } from '@/features/quran/services/content-provider';

/**
 * Some reciters play an ayah as a window inside a longer file: one Haram prayer
 * holds a handful of ayat, and every one of them plays from the same recording.
 * That file is fetched once and kept under a name of its own, so the second
 * ayah read from it never goes back to the network. Naming it after the URL is
 * what keeps two different prayers apart.
 */
export function recordingFileName(url: string): string {
  let hash = 5381;
  for (let index = 0; index < url.length; index += 1) {
    hash = ((hash * 33) ^ url.charCodeAt(index)) >>> 0;
  }
  const extension = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() ?? 'audio';
  return `rec-${hash.toString(16).padStart(8, '0')}.${extension}`;
}

/** True when a track plays a window inside a file that holds more than it. */
export function isWindowedTrack(track: RecitationTrack): boolean {
  return track.startMs !== undefined && track.endMs !== undefined;
}

/**
 * The distinct recordings a list of windowed tracks plays from, in the order
 * the queue reaches them. Files already on the device are left out: only a
 * remote source is worth fetching.
 */
export function windowedRecordingUrls(tracks: readonly RecitationTrack[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const track of tracks) {
    if (!isWindowedTrack(track) || !/^https?:/i.test(track.url) || seen.has(track.url)) {
      continue;
    }
    seen.add(track.url);
    urls.push(track.url);
  }
  return urls;
}
