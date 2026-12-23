import { Directory, DownloadTask, File, Paths } from 'expo-file-system';

import {
  apkDownloadProgress,
  parseSavedApkDownload,
  planApkDownload,
  type SavedApkDownload,
} from '@/features/release/apk-download-state';
import { compareVersions, type LatestRelease } from '@/features/release/latest-release';

type StartActivity = typeof import('expo-intent-launcher').startActivityAsync;

/**
 * Loaded only when an update is installed, and inside try/catch so Metro treats
 * it as optional. A dev setup or an older binary without `expo-intent-launcher`
 * then still starts; the caller falls back to the download page on the error.
 */
function loadStartActivity(): StartActivity {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const launcher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
    return launcher.startActivityAsync;
  } catch {
    throw new Error('expo-intent-launcher is not available in this build.');
  }
}

const APK_MIME_TYPE = 'application/vnd.android.package-archive';
const ACTION_VIEW = 'android.intent.action.VIEW';
/** Intent.FLAG_GRANT_READ_URI_PERMISSION: lets the system installer read our file. */
const FLAG_GRANT_READ_URI_PERMISSION = 1;
/** An error page is a few KB; a real APK is many MB. Guards against saving a web page as the APK. */
const MIN_APK_BYTES = 1_000_000;
/**
 * When resuming from the on-disk size alone (app killed before a pause state
 * could be saved), rewind this much so a half-flushed tail chunk is fetched
 * again instead of trusted. The native resume truncates the file to the
 * offset before appending, so rewinding is always safe.
 */
const RESUME_SAFETY_MARGIN_BYTES = 64 * 1024;
/** Persist progress metadata at most this often while downloading. */
const PERSIST_PROGRESS_INTERVAL_MS = 2_000;

export type ApkDownloadStatus =
  | 'idle'
  | 'downloading'
  | 'paused'
  | 'installing'
  | 'complete'
  | 'error';

export type ApkDownloadSnapshot = {
  status: ApkDownloadStatus;
  /** Release version this snapshot belongs to, or null when idle/unknown. */
  version: string | null;
  progress: number | null;
  bytesWritten: number;
  totalBytes: number;
};

const IDLE_SNAPSHOT: ApkDownloadSnapshot = {
  status: 'idle',
  version: null,
  progress: null,
  bytesWritten: 0,
  totalBytes: 0,
};

/**
 * One download controller for the whole app (home banner, Heart screen): the
 * partial APK and its saved pause state live in the documents directory —
 * not cache, which Android may clear — so closing the app mid-download and
 * coming back resumes from where it stopped instead of starting over.
 */
let snapshot: ApkDownloadSnapshot = IDLE_SNAPSHOT;
const listeners = new Set<() => void>();
let activeTask: DownloadTask | null = null;
let activeRelease: LatestRelease | null = null;
let activeRun: Promise<void> | null = null;
let pauseRequested = false;
let lastPersistAt = 0;
const autoResumeAttempted = new Set<string>();

function emit(next: ApkDownloadSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeApkDownload(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getApkDownloadSnapshot(): ApkDownloadSnapshot {
  return snapshot;
}

function downloadDirectory(): Directory {
  return new Directory(Paths.document, 'mushaf-update');
}

function destinationFile(): File {
  return new File(downloadDirectory(), 'mushaf-update.apk');
}

function stateFile(): File {
  return new File(downloadDirectory(), 'download-state.json');
}

function ensureDirectory(): void {
  downloadDirectory().create({ intermediates: true, idempotent: true });
}

async function loadSaved(): Promise<SavedApkDownload | null> {
  try {
    const file = stateFile();
    if (!file.exists) {
      return null;
    }
    return parseSavedApkDownload(JSON.parse(await file.text()));
  } catch {
    return null;
  }
}

function persist(saved: SavedApkDownload): void {
  try {
    ensureDirectory();
    stateFile().write(JSON.stringify(saved));
  } catch {
    // Persistence is best-effort; the in-memory download still proceeds and
    // the next progress tick / pause tries to save again.
  }
}

function clearSaved(): void {
  try {
    if (stateFile().exists) {
      stateFile().delete();
    }
  } catch {
    // Ignore: a stale state file is revalidated before every resume.
  }
  try {
    if (destinationFile().exists) {
      destinationFile().delete();
    }
  } catch {
    // Ignore.
  }
}

/**
 * Drops a saved partial/complete APK once it is no longer newer than the
 * installed build (e.g. after the update was installed), so a ~160 MB file
 * does not sit in documents forever.
 */
export async function clearStaleApkDownload(installedVersion: string | null): Promise<void> {
  if (installedVersion === null || activeRun !== null) {
    return;
  }
  const saved = await loadSaved();
  if (saved === null) {
    return;
  }
  const comparison = compareVersions(saved.version, installedVersion);
  if (comparison !== null && comparison <= 0) {
    clearSaved();
    if (snapshot.version === saved.version) {
      emit(IDLE_SNAPSHOT);
    }
  }
}

async function openInstaller(file: File): Promise<void> {
  const startActivityAsync = loadStartActivity();
  await startActivityAsync(ACTION_VIEW, {
    data: file.contentUri,
    type: APK_MIME_TYPE,
    flags: FLAG_GRANT_READ_URI_PERMISSION,
  });
}

function progressSnapshot(
  status: ApkDownloadStatus,
  release: LatestRelease,
  bytesWritten: number,
  totalBytes: number,
): ApkDownloadSnapshot {
  return {
    status,
    version: release.version,
    progress: apkDownloadProgress(bytesWritten, totalBytes),
    bytesWritten,
    totalBytes,
  };
}

async function runDownload(release: LatestRelease): Promise<void> {
  ensureDirectory();
  const destination = destinationFile();
  const saved = await loadSaved();
  const destinationSize = destination.exists ? (destination.size ?? 0) : 0;
  let plan = planApkDownload(saved, release, destination.exists, destinationSize);

  // Already downloaded in a previous session: go straight to the installer.
  if (plan === 'install' && saved !== null) {
    emit(progressSnapshot('complete', release, destinationSize, saved.totalBytes));
    emit(progressSnapshot('installing', release, destinationSize, saved.totalBytes));
    await openInstaller(destination);
    emit(progressSnapshot('complete', release, destinationSize, saved.totalBytes));
    return;
  }

  let resumed = false;
  // At most two attempts: a resume that the server rejects (expired range,
  // changed file) falls back to one fresh download instead of failing.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (plan === 'restart') {
      if (destination.exists) {
        destination.delete();
      }
      clearSaved();
    }

    let bytesWritten = plan === 'resume' ? destinationSize : 0;
    let totalBytes = plan === 'resume' && saved !== null ? saved.totalBytes : 0;
    emit(progressSnapshot('downloading', release, bytesWritten, totalBytes));

    const onProgress = (progress: { bytesWritten: number; totalBytes: number }) => {
      bytesWritten = progress.bytesWritten;
      if (progress.totalBytes > 0) {
        totalBytes = progress.totalBytes;
      }
      emit(progressSnapshot('downloading', release, bytesWritten, totalBytes));
      const now = Date.now();
      if (now - lastPersistAt >= PERSIST_PROGRESS_INTERVAL_MS) {
        lastPersistAt = now;
        persist({
          version: release.version,
          apkUrl: release.apkUrl,
          pauseState: {
            url: release.apkUrl,
            fileUri: destination.uri,
            isDirectory: false,
            resumeData:
              saved !== null && plan === 'resume' ? saved.pauseState.resumeData : undefined,
          },
          bytesWritten,
          totalBytes,
          complete: false,
          updatedAt: now,
        });
      }
    };

    let task: DownloadTask;
    if (plan === 'resume' && saved !== null) {
      resumed = true;
      const resumeData =
        saved.pauseState.resumeData ??
        String(Math.max(0, destinationSize - RESUME_SAFETY_MARGIN_BYTES));
      task = DownloadTask.fromSavable(
        { ...saved.pauseState, fileUri: destination.uri, resumeData },
        { onProgress },
      );
    } else {
      task = File.createDownloadTask(release.apkUrl, destination, { onProgress });
    }
    activeTask = task;

    try {
      const file = plan === 'resume' ? await task.resumeAsync() : await task.downloadAsync();
      activeTask = null;

      if (file === null) {
        // Paused (app backgrounded): persist the savable state so the next
        // launch / foreground resumes from here.
        const pauseState = task.savable();
        persist({
          version: release.version,
          apkUrl: release.apkUrl,
          pauseState,
          bytesWritten,
          totalBytes,
          complete: false,
          updatedAt: Date.now(),
        });
        emit(progressSnapshot('paused', release, bytesWritten, totalBytes));
        return;
      }

      if (!file.exists || (file.size ?? 0) < MIN_APK_BYTES) {
        throw new Error('The downloaded file is not a valid APK.');
      }
      const finalSize = file.size ?? bytesWritten;
      persist({
        version: release.version,
        apkUrl: release.apkUrl,
        pauseState: { url: release.apkUrl, fileUri: destination.uri, isDirectory: false },
        bytesWritten: finalSize,
        totalBytes: totalBytes > 0 ? totalBytes : finalSize,
        complete: true,
        updatedAt: Date.now(),
      });
      emit(progressSnapshot('installing', release, finalSize, totalBytes || finalSize));
      await openInstaller(file);
      emit(progressSnapshot('complete', release, finalSize, totalBytes || finalSize));
      return;
    } catch (error) {
      activeTask = null;
      if (resumed && attempt === 0 && !pauseRequested) {
        // The saved resume point was rejected; start once from scratch.
        plan = 'restart';
        resumed = false;
        continue;
      }
      // Keep the partial file and metadata so tapping again resumes.
      persist({
        version: release.version,
        apkUrl: release.apkUrl,
        pauseState: {
          url: release.apkUrl,
          fileUri: destination.uri,
          isDirectory: false,
          resumeData:
            saved !== null && plan === 'resume' ? saved.pauseState.resumeData : undefined,
        },
        bytesWritten,
        totalBytes,
        complete: false,
        updatedAt: Date.now(),
      });
      emit(progressSnapshot('error', release, bytesWritten, totalBytes));
      throw error;
    }
  }
}

/**
 * Starts (or resumes) downloading the release APK and opens the installer
 * when it finishes. Concurrent calls share the one running download.
 * Throws when the download or hand-off fails, so the caller can offer the
 * browser fallback; the partial file is kept for the next attempt.
 */
export function startApkDownload(release: LatestRelease): Promise<void> {
  if (activeRun !== null) {
    return activeRun;
  }
  pauseRequested = false;
  activeRelease = release;
  activeRun = runDownload(release).finally(() => {
    activeRun = null;
    activeTask = null;
    activeRelease = null;
    pauseRequested = false;
  });
  return activeRun;
}

/**
 * Pauses the running download and persists its resume state. Called when the
 * app leaves the foreground, so closing it mid-download loses nothing.
 */
export async function pauseApkDownload(): Promise<void> {
  if (activeTask === null || activeTask.state !== 'active') {
    return;
  }
  pauseRequested = true;
  try {
    await activeTask.pauseAsync();
  } catch {
    // The run loop persists whatever partial state it has on failure.
  }
  if (activeRun !== null) {
    await activeRun.catch(() => undefined);
  }
}

/**
 * On launch / banner mount: if a previous session left a partial or complete
 * download for exactly this release, surface it in the snapshot and resume
 * automatically once per app session. Returns true when a saved download
 * was found (so the banner can show استكمال/تثبيت instead of تنزيل).
 */
export async function restoreSavedApkDownload(
  release: LatestRelease,
  forceAutoResume = false,
): Promise<boolean> {
  if (activeRun !== null) {
    return activeRelease?.version === release.version;
  }
  const destination = destinationFile();
  const saved = await loadSaved();
  const destinationSize = destination.exists ? (destination.size ?? 0) : 0;
  const plan = planApkDownload(saved, release, destination.exists, destinationSize);
  if (plan === 'restart' || saved === null) {
    return false;
  }
  emit(
    progressSnapshot(
      plan === 'install' ? 'complete' : 'paused',
      release,
      destinationSize,
      saved.totalBytes,
    ),
  );
  const key = `${release.version}:${release.apkUrl}`;
  if (plan === 'resume' && (forceAutoResume || !autoResumeAttempted.has(key))) {
    autoResumeAttempted.add(key);
    // Fire and forget: failures land in the snapshot as 'error' with the
    // partial file kept; the banner offers retry and the browser fallback.
    void startApkDownload(release).catch(() => undefined);
  }
  return true;
}
