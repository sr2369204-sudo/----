/**
 * The model and its data, fetched once and kept on the phone.
 *
 * They are 104 MB together, which is too much to ship inside an APK: the
 * download would carry it on every update, on his connection. So the first
 * recitation fetches them once into the app's own files, and every session
 * after that opens them from disk.
 *
 * Nothing here is allowed to wait in silence. Every step reports where it is -
 * which file, how many bytes of how many - and a failure says so in one line
 * with the reason, so the screen can always show something true.
 */
import * as FileSystem from 'expo-file-system/legacy';

import type { EngineAssets } from './engine';

/** Where the files come from. Public, checksummed, and free of any key. */
const BASE_URL = 'https://huggingface.co/muhdur/tilawi-fastconformer-quran/resolve/main';

export const MODEL_FILES = [
  { name: 'fastconformer_full_mixed.onnx', bytes: 88_307_366 },
  { name: 'vocab.json', bytes: 21_062 },
  { name: 'quran_ctc_tokens.json', bytes: 12_211_783 },
  { name: 'quran.json', bytes: 3_186_385 },
] as const;

export type ModelProgress = {
  /** 'checking' | 'downloading' | 'ready' | 'failed' */
  phase: 'checking' | 'downloading' | 'ready' | 'failed';
  /** 0-1 across every file. */
  fraction: number;
  /** Bytes written so far and the total expected. */
  written: number;
  total: number;
  /** The file being fetched right now. */
  file: string;
  /** One plain sentence for the screen, in his language. */
  line: string;
  /** Why it failed, when it did. */
  detail?: string;
};

const DIRECTORY = `${FileSystem.documentDirectory ?? ''}tasmi3-model/`;

function pathOf(name: string): string {
  return `${DIRECTORY}${name}`;
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)}`;
}

function line(progress: Omit<ModelProgress, 'line'>): string {
  if (progress.phase === 'checking') return 'بجهز محرك التسميع…';
  if (progress.phase === 'ready') return 'المحرك جاهز';
  if (progress.phase === 'failed') return 'تعذر تجهيز المحرك';
  const percent = Math.floor(progress.fraction * 100);
  return `بنزل ملفات المحرك ${percent}% (${megabytes(progress.written)} من ${megabytes(progress.total)} ميجا)`;
}

async function ensureDirectory(): Promise<void> {
  const info = await FileSystem.getInfoAsync(DIRECTORY);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(DIRECTORY, { intermediates: true });
  }
}

async function readJson<T>(path: string): Promise<T> {
  const text = await FileSystem.readAsStringAsync(path);
  return JSON.parse(text) as T;
}

/**
 * True when every file is already on disk. Cheap enough to call on mount: four
 * stat calls, no network.
 */
export async function modelIsReady(): Promise<boolean> {
  try {
    for (const file of MODEL_FILES) {
      const info = await FileSystem.getInfoAsync(pathOf(file.name));
      if (!info.exists || (info.size ?? 0) === 0) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export type DownloadOptions = {
  onProgress?: (progress: ModelProgress) => void;
  /** Aborts the download; the files already fetched are kept. */
  signal?: { aborted: boolean };
};

/**
 * Fetches whatever is missing. Returns the assets when everything is on disk,
 * and null when it could not finish - with the reason already reported through
 * `onProgress`, so the caller never has to guess.
 */
export async function downloadModel(options: DownloadOptions = {}): Promise<EngineAssets | null> {
  const total = MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0);
  let written = 0;
  const report = (phase: ModelProgress['phase'], file: string, detail?: string): void => {
    options.onProgress?.({
      phase,
      fraction: total === 0 ? 0 : Math.min(1, written / total),
      written,
      total,
      file,
      line: line({ phase, fraction: written / total, written, total, file }),
      detail,
    });
  };

  try {
    report('checking', '');
    await ensureDirectory();
    for (const file of MODEL_FILES) {
      if (options.signal?.aborted) return null;
      const destination = pathOf(file.name);
      const info = await FileSystem.getInfoAsync(destination);
      if (info.exists && (info.size ?? 0) > 0) {
        written += info.size ?? 0;
        report('downloading', file.name);
        continue;
      }
      const startedAt = written;
      const download = FileSystem.createDownloadResumable(
        `${BASE_URL}/${file.name}`,
        destination,
        {},
        (progress) => {
          const done = startedAt + (progress.totalBytesWritten ?? 0);
          options.onProgress?.({
            phase: 'downloading',
            fraction: total === 0 ? 0 : Math.min(1, done / total),
            written: done,
            total,
            file: file.name,
            line: line({
              phase: 'downloading',
              fraction: done / total,
              written: done,
              total,
              file: file.name,
            }),
          });
        },
      );
      const result = await download.downloadAsync();
      if (!result || !result.uri) throw new Error(`تعذر تنزيل ${file.name}`);
      const after = await FileSystem.getInfoAsync(destination);
      written = startedAt + (after.exists ? (after.size ?? file.bytes) : file.bytes);
      report('downloading', file.name);
    }

    const assets: EngineAssets = {
      modelPath: pathOf('fastconformer_full_mixed.onnx'),
      vocab: await readJson<Record<string, string>>(pathOf('vocab.json')),
      quranCtcTokens: await readJson(pathOf('quran_ctc_tokens.json')),
      quran: await readJson<unknown[]>(pathOf('quran.json')),
    };
    report('ready', '');
    return assets;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    report('failed', '', detail);
    return null;
  }
}

/** Loads the assets from disk when they are all there, or null. */
export async function loadModelFromDisk(): Promise<EngineAssets | null> {
  if (!(await modelIsReady())) return null;
  try {
    return {
      modelPath: pathOf('fastconformer_full_mixed.onnx'),
      vocab: await readJson<Record<string, string>>(pathOf('vocab.json')),
      quranCtcTokens: await readJson(pathOf('quran_ctc_tokens.json')),
      quran: await readJson<unknown[]>(pathOf('quran.json')),
    };
  } catch {
    return null;
  }
}

/** How much of the model is on disk, for a line on screen. */
export async function modelSizeOnDisk(): Promise<number> {
  let total = 0;
  for (const file of MODEL_FILES) {
    try {
      const info = await FileSystem.getInfoAsync(pathOf(file.name));
      if (info.exists) total += info.size ?? 0;
    } catch {
      // A file that cannot be read counts as missing.
    }
  }
  return total;
}
