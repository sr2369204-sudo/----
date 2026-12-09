/**
 * The name one Haram prayer is stored under on the device.
 *
 * A prayer is a single long recording that holds several ayat, so every ayah
 * inside it shares one stored copy: the name comes from the recording itself,
 * never from the ayah. Anything a file system may dislike is folded to an
 * underscore, and the extension is kept so the player reads the same format it
 * would have read from the network.
 */

/** Long enough to stay unique, short enough for every file system. */
const MAX_NAME_LENGTH = 120;

function safePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
}

export function haramPrayerFileName(url: string): string | null {
  if (!url) {
    return null;
  }
  const withoutQuery = url.split('?')[0].split('#')[0];
  const lastSlash = withoutQuery.lastIndexOf('/');
  if (lastSlash < 0 || lastSlash === withoutQuery.length - 1) {
    return null;
  }
  const parent = withoutQuery.slice(0, lastSlash);
  const item = parent.slice(parent.lastIndexOf('/') + 1);
  let fileName: string;
  try {
    fileName = decodeURIComponent(withoutQuery.slice(lastSlash + 1));
  } catch {
    return null;
  }
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? safePart(fileName.slice(dot + 1).toLowerCase()) : 'mp3';
  const safeItem = safePart(item);
  const safeBase = safePart(base);
  if (!safeBase) {
    return null;
  }
  const stem = `prayer-${safeItem ? `${safeItem}-` : ''}${safeBase}`.slice(0, MAX_NAME_LENGTH);
  return `${stem}.${extension || 'mp3'}`;
}
