import { Directory, File, Paths } from 'expo-file-system';

import { DOWNLOADABLE_VOICES, type DownloadableVoice } from '@/features/prayer/data/adhan-voices';

/** Where downloaded voices live: the app's private storage, kept until the app is uninstalled. */
function folder(): Directory {
  return new Directory(Paths.document, 'adhan-voices');
}

function fileFor(voice: DownloadableVoice): File {
  return new File(folder(), `${voice.id}.mp3`);
}

const ready = new Map<string, string>();

function isComplete(voice: DownloadableVoice): boolean {
  try {
    const file = fileFor(voice);
    return file.exists && (file.size ?? 0) === voice.bytes;
  } catch {
    return false;
  }
}

/** Plain file path (what the Android service opens) for a voice that is fully downloaded, else null. */
export function downloadedVoicePath(id: string): string | null {
  return ready.get(id) ?? null;
}

/** Looks at the storage once at start so `adhanFor` can answer without waiting. */
export function refreshDownloadedVoices(): string[] {
  ready.clear();
  for (const voice of DOWNLOADABLE_VOICES) {
    if (isComplete(voice)) {
      ready.set(voice.id, decodeURI(fileFor(voice).uri.replace(/^file:\/\//, '')));
    }
  }
  return [...ready.keys()];
}

export function isVoiceDownloaded(id: string): boolean {
  return ready.has(id);
}

const inFlight = new Map<string, Promise<void>>();

/** Downloads one voice (a second call for the same voice waits for the first); throws if the file is partial. */
export function downloadVoice(voice: DownloadableVoice): Promise<void> {
  const existing = inFlight.get(voice.id);
  if (existing) {
    return existing;
  }
  const task = fetchVoice(voice).finally(() => inFlight.delete(voice.id));
  inFlight.set(voice.id, task);
  return task;
}

async function fetchVoice(voice: DownloadableVoice): Promise<void> {
  const dir = folder();
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  const destination = fileFor(voice);
  if (destination.exists) {
    destination.delete();
  }
  const saved = await File.downloadFileAsync(voice.url, destination);
  if (!saved.exists || (saved.size ?? 0) !== voice.bytes) {
    try {
      saved.delete();
    } catch {
      // Already gone.
    }
    throw new Error('The downloaded adhan file is incomplete.');
  }
  ready.set(voice.id, decodeURI(saved.uri.replace(/^file:\/\//, '')));
}

export function removeVoice(voice: DownloadableVoice): void {
  try {
    const file = fileFor(voice);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Nothing to remove.
  }
  ready.delete(voice.id);
}

// Looked at once at start so the adhan screen and the scheduler know what is already downloaded.
refreshDownloadedVoices();
