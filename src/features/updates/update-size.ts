import type { Manifest } from 'expo-updates';

/**
 * Where the release workflow leaves the size of the update it just published:
 * `{ "bundleBytes": 15366359, "assets": { "<key>": bytes, … } }`.
 *
 * Expo's own update manifest carries no sizes, and the files are served by a
 * CDN that refuses anything but the app's updater, so the app cannot measure an
 * update before it downloads it. The numbers come from the same export the
 * update was built from, and every key there is one the app sees in the
 * manifest it is offered.
 */
export const UPDATE_SIZE_MAP_URL =
  'https://raw.githubusercontent.com/sr2369204-sudo/----/ota-size/ota-size.json';

export type UpdateSizeMap = {
  /** The code bundle, which every update downloads whole. */
  bundleBytes: number;
  /** Bytes per asset key: images, fonts, anything that is not the bundle. */
  assets: Record<string, number>;
};

type ManifestAssetLike = { key?: string; url?: string };

/** The published map, or null when it is missing or not the shape we expect. */
export function parseUpdateSizeMap(value: unknown): UpdateSizeMap | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as { bundleBytes?: unknown; assets?: unknown };
  const bundleBytes = record.bundleBytes;
  if (typeof bundleBytes !== 'number' || !Number.isFinite(bundleBytes) || bundleBytes <= 0) {
    return null;
  }
  const assets: Record<string, number> = {};
  if (record.assets && typeof record.assets === 'object') {
    for (const [key, bytes] of Object.entries(record.assets as Record<string, unknown>)) {
      if (typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0) {
        assets[key] = bytes;
      }
    }
  }
  return { bundleBytes, assets };
}

function assetKeys(manifest: { assets?: ManifestAssetLike[] } | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const asset of manifest?.assets ?? []) {
    if (asset?.key) {
      keys.add(asset.key);
    }
  }
  return keys;
}

/**
 * What the phone still has to fetch: the bundle, which is new with every
 * update, plus the assets the running update does not already hold. Expo keeps
 * assets across updates by key, so the files already on the device cost
 * nothing.
 *
 * Returns null rather than a wrong number: if an asset the update needs is not
 * in the map, the map belongs to another release and the size is unknown.
 */
export function bytesToDownload(
  offered: { assets?: ManifestAssetLike[] } | null | undefined,
  running: { assets?: ManifestAssetLike[] } | null | undefined,
  map: UpdateSizeMap | null,
): number | null {
  if (!map) {
    return null;
  }
  const held = assetKeys(running);
  let total = map.bundleBytes;
  for (const asset of offered?.assets ?? []) {
    const key = asset?.key;
    if (!key || held.has(key)) {
      continue;
    }
    const bytes = map.assets[key];
    if (bytes === undefined) {
      return null;
    }
    total += bytes;
  }
  return total > 0 ? total : null;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toArabicDigits(value: string): string {
  return value.replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);
}

/** «١٥ ميجا» above ten megabytes, «٨٫٤ ميجا» below it. */
export function formatUpdateSize(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  const rounded = megabytes >= 10 ? Math.round(megabytes) : Math.round(megabytes * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', '٫');
  return `${toArabicDigits(text)} ميجا`;
}

/**
 * Reads the published map. Any failure is quiet: the update dialog simply shows
 * no size, which is what it did before this existed.
 */
export async function fetchUpdateSizeMap(
  updateId: string,
  timeoutMs = 5000,
): Promise<UpdateSizeMap | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${UPDATE_SIZE_MAP_URL}?v=${encodeURIComponent(updateId)}`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    return parseUpdateSizeMap(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The line the update dialog shows, or null when the size is not known. */
export async function updateSizeLabel(
  offered: Manifest,
  running: Partial<Manifest> | null | undefined,
): Promise<string | null> {
  const map = await fetchUpdateSizeMap(offered.id);
  const bytes = bytesToDownload(offered, running, map);
  return bytes === null ? null : formatUpdateSize(bytes);
}
