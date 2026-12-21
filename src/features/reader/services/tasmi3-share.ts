/**
 * Getting a tasmee recording out of the app without a new native build.
 *
 * The 1.4.0 binary has no expo-sharing and no expo-media-library, and
 * expo-intent-launcher can only put strings in intent extras, while
 * receivers such as WhatsApp expect a Uri parcelable in EXTRA_STREAM and
 * reject a string stream ("Couldn't share"). So direct sharing from this
 * build is best-effort only.
 *
 * The reliable OTA path is the Storage Access Framework inside the
 * already-shipped expo-file-system: the user picks a public folder
 * (Downloads), the recording is written there as a real file, and from
 * there it can be shared from the file manager or attached in WhatsApp
 * as a document. No new native module is needed for any of that.
 */

const MIME_BY_EXTENSION: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.3gp': 'audio/3gpp',
  '.ogg': 'audio/ogg',
  '.caf': 'audio/x-caf',
};

/** Specific MIME type for a recording file; wildcard only when unknown. */
export function recordingMimeType(fileUri: string): string {
  const path = fileUri.split(/[?#]/)[0].toLowerCase();
  const dot = path.lastIndexOf('.');
  if (dot < 0) return 'audio/*';
  return MIME_BY_EXTENSION[path.slice(dot)] ?? 'audio/*';
}

/**
 * File name (without extension, as SAF createFileAsync expects) for the
 * exported copy, e.g. "tasmi3-20261221-2351". The extension comes from
 * the MIME type when the system creates the file.
 */
export function recordingExportName(createdAtIso: string): string {
  const date = new Date(createdAtIso);
  if (Number.isNaN(date.getTime())) return 'tasmi3-recording';
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `tasmi3-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

/** Shown after a direct-share attempt, which this build cannot guarantee. */
export const SHARE_FALLBACK_GUIDANCE =
  'لو المشاركة المباشرة ما وصلتش، دوس زر الحفظ عشان التسجيل يتحفظ في التنزيلات، وبعدين شاركه من مدير الملفات أو أرفقه في واتساب كمستند.';

/** Shown once the recording is safely in the folder the user picked. */
export const SAVED_TO_DOWNLOADS_GUIDANCE =
  'اتحفظ التسجيل في المجلد اللي اخترته. دلوقتي تقدر تشاركه من مدير الملفات، أو ترفقه في واتساب كمستند من التنزيلات.';

export type Tasmi3ShareIntent = {
  action: string;
  data: string;
  type: string;
  extra: Record<string, string>;
  flags: number;
};

/** FLAG_GRANT_READ_URI_PERMISSION */
export const FLAG_GRANT_READ_URI_PERMISSION = 1;

/**
 * Best-effort SEND intent for this build. The content Uri goes in `data`
 * (with the MIME type) so the read grant applies to it, and also in
 * EXTRA_STREAM for receivers that parse a string there. Receivers that
 * require a Uri parcelable in EXTRA_STREAM will still refuse; that is
 * what the save-to-Downloads path above is for.
 */
export function buildTasmi3ShareIntent(
  contentUri: string,
  fileUri: string,
): Tasmi3ShareIntent {
  return {
    action: 'android.intent.action.SEND',
    data: contentUri,
    type: recordingMimeType(fileUri),
    extra: {
      'android.intent.extra.STREAM': contentUri,
      'android.intent.extra.SUBJECT': 'تسجيل تسميع',
    },
    flags: FLAG_GRANT_READ_URI_PERMISSION,
  };
}
