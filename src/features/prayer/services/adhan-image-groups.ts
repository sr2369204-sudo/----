/**
 * Photo groups for the adhan screen. A group is an ordered list of photo ids
 * (the adhan screen shows them in that order, one per phrase) and each prayer
 * is assigned to one group, e.g. night photos for Fajr, Maghrib and Isha.
 * Pure functions only, so they can be tested without the app.
 */
export type AdhanPrayer = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type ImageGroup = { id: string; name: string; images: string[] };

export type ImageGroupSettings = {
  imageGroups: ImageGroup[];
  /** Group of each prayer, by group id. */
  prayerGroup: Partial<Record<AdhanPrayer, string>>;
};

export const NIGHT_GROUP_ID = 'night';
export const DAY_GROUP_ID = 'day';

const NIGHT_IMAGES = ['user_01', 'user_03', 'user_10', 'user_11', 'user_12', 'user_13'];
const DAY_IMAGES = [
  'user_02',
  'user_04',
  'user_05',
  'user_06',
  'user_07',
  'user_08',
  'user_09',
  'user_14',
  'haram',
  'nabawi_wide',
  'nabawi_medium',
  'aqsa_11',
  'aqsa_2',
  'aqsa_4',
  'aqsa_9',
  'aqsa_10',
];

export const DEFAULT_PRAYER_GROUP: Record<AdhanPrayer, string> = {
  fajr: NIGHT_GROUP_ID,
  dhuhr: DAY_GROUP_ID,
  asr: DAY_GROUP_ID,
  maghrib: NIGHT_GROUP_ID,
  isha: NIGHT_GROUP_ID,
};

const PRAYERS = Object.keys(DEFAULT_PRAYER_GROUP) as AdhanPrayer[];

/** The two starting groups. Photos the user hid before groups existed are left out. */
export function defaultImageGroups(hiddenImages: string[] = []): ImageGroupSettings {
  const keep = (ids: string[]) => ids.filter((id) => !hiddenImages.includes(id));
  const night = keep(NIGHT_IMAGES);
  const day = keep(DAY_IMAGES);
  return {
    imageGroups: [
      { id: NIGHT_GROUP_ID, name: 'مجموعة الليل', images: night.length > 0 ? night : NIGHT_IMAGES },
      { id: DAY_GROUP_ID, name: 'مجموعة النهار', images: day.length > 0 ? day : DAY_IMAGES },
    ],
    prayerGroup: { ...DEFAULT_PRAYER_GROUP },
  };
}

/** Reads saved groups, dropping unknown photos and empty groups; falls back to the defaults. */
export function parseImageGroups(
  saved: { imageGroups?: unknown; prayerGroup?: unknown; hiddenImages?: unknown },
  knownImageIds: string[],
): ImageGroupSettings {
  const hidden = Array.isArray(saved.hiddenImages) ? (saved.hiddenImages as string[]) : [];
  if (!Array.isArray(saved.imageGroups)) {
    return defaultImageGroups(hidden);
  }
  const groups: ImageGroup[] = [];
  for (const raw of saved.imageGroups as Partial<ImageGroup>[]) {
    if (!raw || typeof raw.id !== 'string' || groups.some((group) => group.id === raw.id)) {
      continue;
    }
    const images = Array.isArray(raw.images)
      ? Array.from(new Set(raw.images.filter((id) => knownImageIds.includes(id))))
      : [];
    groups.push({ id: raw.id, name: typeof raw.name === 'string' && raw.name ? raw.name : 'مجموعة', images });
  }
  if (groups.every((group) => group.images.length === 0)) {
    return defaultImageGroups(hidden);
  }
  const prayerGroup: Partial<Record<AdhanPrayer, string>> = {};
  const savedMap = (saved.prayerGroup && typeof saved.prayerGroup === 'object' ? saved.prayerGroup : {}) as Record<
    string,
    unknown
  >;
  for (const prayer of PRAYERS) {
    const id = savedMap[prayer];
    if (typeof id === 'string' && groups.some((group) => group.id === id && group.images.length > 0)) {
      prayerGroup[prayer] = id;
    }
  }
  return { imageGroups: groups, prayerGroup };
}

/** Photo ids to show for a prayer, in order. Never empty: falls back to every known photo. */
export function imageIdsForPrayer(
  settings: ImageGroupSettings,
  prayer: string | null | undefined,
  allImageIds: string[],
): string[] {
  const groupId = prayer ? settings.prayerGroup[prayer as AdhanPrayer] : undefined;
  const group = settings.imageGroups.find((entry) => entry.id === groupId);
  const fallbackGroup = settings.imageGroups.find((entry) => entry.images.length > 0);
  const images = (group && group.images.length > 0 ? group : fallbackGroup)?.images ?? [];
  return images.length > 0 ? images : allImageIds;
}

export function groupOfPrayer(settings: ImageGroupSettings, prayer: AdhanPrayer): string | null {
  const id = settings.prayerGroup[prayer];
  return settings.imageGroups.some((group) => group.id === id) ? (id as string) : null;
}

function updateGroup<T extends ImageGroupSettings>(
  settings: T,
  groupId: string,
  change: (images: string[]) => string[],
): T {
  return {
    ...settings,
    imageGroups: settings.imageGroups.map((group) =>
      group.id === groupId ? { ...group, images: change(group.images) } : group,
    ),
  };
}

/** Moves a photo one place earlier (-1) or later (+1) inside its group. */
export function moveImage<T extends ImageGroupSettings>(settings: T, groupId: string, imageId: string, step: -1 | 1) {
  return updateGroup(settings, groupId, (images) => {
    const from = images.indexOf(imageId);
    const to = from + step;
    if (from === -1 || to < 0 || to >= images.length) {
      return images;
    }
    const next = [...images];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });
}

/** Adds the photo at the end of the group, or removes it. A group always keeps at least one photo. */
export function toggleImage<T extends ImageGroupSettings>(settings: T, groupId: string, imageId: string) {
  return updateGroup(settings, groupId, (images) => {
    if (images.includes(imageId)) {
      return images.length > 1 ? images.filter((id) => id !== imageId) : images;
    }
    return [...images, imageId];
  });
}

/** A prayer uses this group from now on. Empty groups can't be picked. */
export function assignPrayer<T extends ImageGroupSettings>(settings: T, groupId: string, prayer: AdhanPrayer) {
  const group = settings.imageGroups.find((entry) => entry.id === groupId);
  if (!group || group.images.length === 0) {
    return settings;
  }
  return { ...settings, prayerGroup: { ...settings.prayerGroup, [prayer]: groupId } };
}

export const MAX_IMAGE_GROUPS = 6;

/** New group that starts with a copy of the photos of `copyFrom`, so it is never empty. */
export function addGroup<T extends ImageGroupSettings>(settings: T, copyFrom: string, now = Date.now()) {
  if (settings.imageGroups.length >= MAX_IMAGE_GROUPS) {
    return settings;
  }
  const source = settings.imageGroups.find((group) => group.id === copyFrom) ?? settings.imageGroups[0];
  const id = `g${now.toString(36)}`;
  const name = `مجموعة ${settings.imageGroups.length + 1}`;
  return { ...settings, imageGroups: [...settings.imageGroups, { id, name, images: [...(source?.images ?? [])] }] };
}

/** Removes a group; its prayers move to the first remaining group. The last group can't be removed. */
export function removeGroup<T extends ImageGroupSettings>(settings: T, groupId: string): T {
  if (settings.imageGroups.length <= 1) {
    return settings;
  }
  const imageGroups = settings.imageGroups.filter((group) => group.id !== groupId);
  const prayerGroup = { ...settings.prayerGroup };
  for (const prayer of PRAYERS) {
    if (prayerGroup[prayer] === groupId) {
      prayerGroup[prayer] = imageGroups[0].id;
    }
  }
  return { ...settings, imageGroups, prayerGroup };
}
