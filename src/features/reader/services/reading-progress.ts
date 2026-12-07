import type { SQLiteDatabase } from 'expo-sqlite';

const DAILY_PLAN_KEY = 'reader.dailyReadingPlan';
const LAST_POSITION_KEY = 'reader.lastPosition';
const POSITION_HISTORY_KEY = 'reader.positionHistory';
const DAILY_PLAN_FORMAT = 'mushaf-daily-reading-plan';
const LAST_POSITION_FORMAT = 'mushaf-last-reading-position';
const POSITION_HISTORY_FORMAT = 'mushaf-reading-position-history';

/**
 * How many places the home card holds at once, the pinned one included: four
 * places in all, one of them pinned when a place is pinned.
 */
export const MAX_POSITION_HISTORY = 4;

export const DEFAULT_DAILY_AYAH_TARGET = 20;
export const DAILY_AYAH_TARGET_STEP = 5;
export const MAX_DAILY_AYAH_TARGET = 500;

export type DailyReadingPlan = {
  date: string;
  targetAyahs: number;
  completedAyahs: string[];
};

export type AyahReference = {
  surahNumber: number;
  ayahNumber: number;
};

export type LastReadingPosition = {
  surahNumber: number;
  ayahNumber: number;
  pageNumber: number;
};

/**
 * One place the reader stopped at, kept in the history the home card swipes
 * through. A place is identified by its surah, so reading on inside the same
 * surah updates that place instead of filling the history with page after page.
 */
export type ReadingPositionEntry = LastReadingPosition & {
  /** ISO instant the place was last read. */
  at: string;
  /** One place at a time is pinned, and it keeps the landing card on home. */
  pinned: boolean;
};

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDailyReadingPlan(
  value: string | null,
  date: Date = new Date(),
): DailyReadingPlan {
  const today = getLocalDateKey(date);
  if (value === null) {
    return { date: today, targetAyahs: DEFAULT_DAILY_AYAH_TARGET, completedAyahs: [] };
  }

  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed) || parsed.format !== DAILY_PLAN_FORMAT || !isValidDate(parsed.date)) {
    throw new Error('بيانات خطة القراءة اليومية المحفوظة غير صالحة.');
  }

  if (parsed.version === 1) {
    if (
      !isValidPageTarget(parsed.targetPages) ||
      !Array.isArray(parsed.visitedPages) ||
      !parsed.visitedPages.every(isValidPageNumber)
    ) {
      throw new Error('بيانات خطة القراءة اليومية المحفوظة غير صالحة.');
    }
    return { date: today, targetAyahs: DEFAULT_DAILY_AYAH_TARGET, completedAyahs: [] };
  }

  if (
    parsed.version !== 2 ||
    !isValidAyahTarget(parsed.targetAyahs) ||
    !Array.isArray(parsed.completedAyahs) ||
    !parsed.completedAyahs.every(isValidAyahReferenceKey)
  ) {
    throw new Error('بيانات خطة القراءة اليومية المحفوظة غير صالحة.');
  }

  const completedAyahs = [...new Set(parsed.completedAyahs as string[])];
  return {
    date: today,
    targetAyahs: parsed.targetAyahs,
    completedAyahs: parsed.date === today ? completedAyahs : [],
  };
}

export function serializeDailyReadingPlan(plan: DailyReadingPlan): string {
  validatePlan(plan);
  return JSON.stringify({
    format: DAILY_PLAN_FORMAT,
    version: 2,
    ...plan,
  });
}

export function toggleDailyAyahs(
  plan: DailyReadingPlan,
  references: AyahReference[],
): DailyReadingPlan {
  validatePlan(plan);
  if (references.length === 0 || !references.every(isValidAyahReference)) {
    throw new RangeError('حدد آية واحدة على الأقل من المصحف.');
  }
  const keys = [...new Set(references.map(ayahReferenceKey))];
  const completed = new Set(plan.completedAyahs);
  const remove = keys.every((key) => completed.has(key));
  for (const key of keys) {
    if (remove) {
      completed.delete(key);
    } else {
      completed.add(key);
    }
  }
  return { ...plan, completedAyahs: [...completed].sort(compareAyahKeys) };
}

export function parseLastReadingPosition(value: string | null): LastReadingPosition | null {
  if (value === null) {
    return null;
  }
  const parsed: unknown = JSON.parse(value);
  if (
    !isRecord(parsed) ||
    parsed.format !== LAST_POSITION_FORMAT ||
    parsed.version !== 1 ||
    !isValidSurahNumber(parsed.surahNumber) ||
    !Number.isInteger(parsed.ayahNumber) ||
    (parsed.ayahNumber as number) < 1 ||
    (parsed.ayahNumber as number) > 286 ||
    !isValidPageNumber(parsed.pageNumber)
  ) {
    throw new Error('موضع القراءة المحفوظ غير صالح.');
  }
  return {
    surahNumber: parsed.surahNumber,
    ayahNumber: parsed.ayahNumber as number,
    pageNumber: parsed.pageNumber,
  };
}

export async function loadDailyReadingPlan(
  database: SQLiteDatabase,
  date: Date = new Date(),
): Promise<DailyReadingPlan> {
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    DAILY_PLAN_KEY,
  );
  const plan = parseDailyReadingPlan(row?.value ?? null, date);
  if (row && (plan.date !== getStoredPlanDate(row.value) || getStoredPlanVersion(row.value) !== 2)) {
    await saveSetting(database, DAILY_PLAN_KEY, serializeDailyReadingPlan(plan));
  }
  return plan;
}

export async function setDailyAyahTarget(
  database: SQLiteDatabase,
  targetAyahs: number,
  date: Date = new Date(),
): Promise<DailyReadingPlan> {
  if (!isValidAyahTarget(targetAyahs)) {
    throw new RangeError(`هدف القراءة يجب أن يكون بين ١ و${MAX_DAILY_AYAH_TARGET} آية.`);
  }
  const plan = await loadDailyReadingPlan(database, date);
  const updated = { ...plan, targetAyahs };
  await saveSetting(database, DAILY_PLAN_KEY, serializeDailyReadingPlan(updated));
  return updated;
}

export async function toggleDailyAyahCompletion(
  database: SQLiteDatabase,
  references: AyahReference[],
  date: Date = new Date(),
): Promise<DailyReadingPlan> {
  const plan = await loadDailyReadingPlan(database, date);
  const updated = toggleDailyAyahs(plan, references);
  if (updated.completedAyahs !== plan.completedAyahs) {
    await saveSetting(database, DAILY_PLAN_KEY, serializeDailyReadingPlan(updated));
  }
  return updated;
}

export async function loadLastReadingPosition(
  database: SQLiteDatabase,
): Promise<LastReadingPosition | null> {
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    LAST_POSITION_KEY,
  );
  return parseLastReadingPosition(row?.value ?? null);
}

/**
 * Saves the place the reader stopped at and files it into the swipe history the
 * home card reads. Returns the history after the write, ready for the cache.
 */
export async function saveLastReadingPosition(
  database: SQLiteDatabase,
  position: LastReadingPosition,
): Promise<ReadingPositionEntry[]> {
  if (
    !isValidSurahNumber(position.surahNumber) ||
    !isValidAyahNumber(position.ayahNumber) ||
    !isValidPageNumber(position.pageNumber)
  ) {
    throw new RangeError('موضع القراءة غير صالح.');
  }
  const history = recordReadingPosition(await loadReadingPositionHistory(database), position);
  await saveSetting(
    database,
    LAST_POSITION_KEY,
    JSON.stringify({
      format: LAST_POSITION_FORMAT,
      version: 1,
      ...position,
    }),
  );
  await saveSetting(database, POSITION_HISTORY_KEY, serializePositionHistory(history));
  return history;
}

/**
 * Reads the places behind the home card. Bad text never breaks the screen: an
 * unreadable history reads as an empty one. A reader coming from a build that
 * only stored the last place gets that place as the first entry, so the card
 * still opens on something real.
 */
export async function loadReadingPositionHistory(
  database: SQLiteDatabase,
): Promise<ReadingPositionEntry[]> {
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    POSITION_HISTORY_KEY,
  );
  if (row?.value !== undefined) {
    return parsePositionHistory(row.value);
  }
  let last: LastReadingPosition | null = null;
  try {
    last = await loadLastReadingPosition(database);
  } catch {
    last = null;
  }
  if (last === null) {
    return [];
  }
  const seeded = recordReadingPosition([], last);
  await saveSetting(database, POSITION_HISTORY_KEY, serializePositionHistory(seeded));
  return seeded;
}

/** Pins the place the card is showing, or unpins it when it already is. */
export async function togglePinnedReadingPosition(
  database: SQLiteDatabase,
  surahNumber: number,
): Promise<ReadingPositionEntry[]> {
  const history = await loadReadingPositionHistory(database);
  const updated = togglePinnedPosition(history, surahNumber);
  if (updated !== history) {
    await saveSetting(database, POSITION_HISTORY_KEY, serializePositionHistory(updated));
  }
  return updated;
}

export function parsePositionHistory(value: string | null): ReadingPositionEntry[] {
  if (value === null) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (
    !isRecord(parsed) ||
    parsed.format !== POSITION_HISTORY_FORMAT ||
    parsed.version !== 1 ||
    !Array.isArray(parsed.entries)
  ) {
    return [];
  }
  const entries: ReadingPositionEntry[] = [];
  const surahs = new Set<number>();
  let pinnedTaken = false;
  for (const raw of parsed.entries) {
    if (
      !isRecord(raw) ||
      !isValidSurahNumber(raw.surahNumber) ||
      !isValidAyahNumber(raw.ayahNumber) ||
      !isValidPageNumber(raw.pageNumber) ||
      typeof raw.at !== 'string' ||
      surahs.has(raw.surahNumber)
    ) {
      continue;
    }
    const pinned: boolean = raw.pinned === true && !pinnedTaken;
    pinnedTaken = pinned || pinnedTaken;
    surahs.add(raw.surahNumber);
    entries.push({
      surahNumber: raw.surahNumber,
      ayahNumber: raw.ayahNumber,
      pageNumber: raw.pageNumber,
      at: raw.at,
      pinned,
    });
  }
  return trimPositionHistory(entries);
}

export function serializePositionHistory(entries: ReadingPositionEntry[]): string {
  return JSON.stringify({
    format: POSITION_HISTORY_FORMAT,
    version: 1,
    entries,
  });
}

/**
 * Files a place as the newest one. The same surah is never listed twice, so
 * two saves in a row never repeat a place and a long read stays one entry that
 * keeps moving to the front.
 */
export function recordReadingPosition(
  entries: ReadingPositionEntry[],
  position: LastReadingPosition,
  at: string = new Date().toISOString(),
): ReadingPositionEntry[] {
  const previous = entries.find((entry) => entry.surahNumber === position.surahNumber);
  const rest = entries.filter((entry) => entry.surahNumber !== position.surahNumber);
  const next: ReadingPositionEntry = {
    surahNumber: position.surahNumber,
    ayahNumber: position.ayahNumber,
    pageNumber: position.pageNumber,
    at,
    pinned: previous?.pinned ?? false,
  };
  return trimPositionHistory([next, ...rest]);
}

/** Pinning one place releases any other, so the card holds a single pin. */
export function togglePinnedPosition(
  entries: ReadingPositionEntry[],
  surahNumber: number,
): ReadingPositionEntry[] {
  const target = entries.find((entry) => entry.surahNumber === surahNumber);
  if (!target) {
    return entries;
  }
  const pinning = !target.pinned;
  return entries.map((entry) => ({
    ...entry,
    pinned: pinning && entry.surahNumber === surahNumber,
  }));
}

/**
 * The swipe order: oldest on the left, newest on the right, so a drag to the
 * left brings a newer place and a drag to the right brings an older one. A
 * pinned place takes the right-hand landing slot, the card home opens on.
 */
export function orderForPager(entries: ReadingPositionEntry[]): ReadingPositionEntry[] {
  const pinned = entries.filter((entry) => entry.pinned);
  const rest = entries.filter((entry) => !entry.pinned);
  return [...rest.slice().reverse(), ...pinned];
}

function trimPositionHistory(entries: ReadingPositionEntry[]): ReadingPositionEntry[] {
  // A pinned place takes one of the places the card holds and is never the one
  // the cap pushes out, so it leaves room for one fewer of the others.
  const budget = MAX_POSITION_HISTORY - (entries.some((entry) => entry.pinned) ? 1 : 0);
  let keptUnpinned = 0;
  return entries.filter((entry) => {
    if (entry.pinned) {
      return true;
    }
    keptUnpinned += 1;
    return keptUnpinned <= budget;
  });
}

async function saveSetting(
  database: SQLiteDatabase,
  key: string,
  value: string,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    value,
    new Date().toISOString(),
  );
}

function getStoredPlanDate(value: string): string {
  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed) || !isValidDate(parsed.date)) {
    throw new Error('بيانات خطة القراءة اليومية المحفوظة غير صالحة.');
  }
  return parsed.date;
}

function getStoredPlanVersion(value: string): number {
  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed) || !Number.isInteger(parsed.version)) {
    throw new Error('بيانات خطة القراءة اليومية المحفوظة غير صالحة.');
  }
  return parsed.version as number;
}

function validatePlan(plan: DailyReadingPlan): void {
  if (
    !isValidDate(plan.date) ||
    !isValidAyahTarget(plan.targetAyahs) ||
    !Array.isArray(plan.completedAyahs) ||
    !plan.completedAyahs.every(isValidAyahReferenceKey)
  ) {
    throw new RangeError('بيانات خطة القراءة اليومية غير صالحة.');
  }
}

function isValidPageTarget(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100;
}

function isValidPageNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 604;
}

function isValidAyahTarget(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_DAILY_AYAH_TARGET;
}

function isValidAyahNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 286;
}

function isValidAyahReference(value: unknown): value is AyahReference {
  return (
    isRecord(value) &&
    isValidSurahNumber(value.surahNumber) &&
    Number.isInteger(value.ayahNumber) &&
    (value.ayahNumber as number) >= 1 &&
    (value.ayahNumber as number) <= 286
  );
}

function isValidAyahReferenceKey(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = /^(\d{1,3}):(\d{1,3})$/.exec(value);
  return Boolean(match && isValidAyahReference({
    surahNumber: Number(match[1]),
    ayahNumber: Number(match[2]),
  }));
}

function ayahReferenceKey(reference: AyahReference): string {
  return `${reference.surahNumber}:${reference.ayahNumber}`;
}

function compareAyahKeys(first: string, second: string): number {
  const [firstSurah, firstAyah] = first.split(':').map(Number);
  const [secondSurah, secondAyah] = second.split(':').map(Number);
  return firstSurah - secondSurah || firstAyah - secondAyah;
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidSurahNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 114;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
