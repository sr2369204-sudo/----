import type { SQLiteDatabase } from 'expo-sqlite';

import type { QuranAyah, QuranWord } from '@/features/quran/types';
import type { ReaderSelection } from '@/features/reader/state/selection-store';

/**
 * The reader keeps the ayahs (or the rub') it has selected across page turns
 * and across restarts, so a run picked for a reciter is still there when the
 * reader comes back to its page. It lives in `app_settings` next to the reading
 * position, in the same shape: a small JSON document with a format marker.
 */
export const SELECTION_KEY = 'reader.selection';
const SELECTION_FORMAT = 'mushaf-reader-selection';
const SELECTION_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSurahNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 114;
}

function isAyahNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 286;
}

function isPresentation(value: unknown): value is ReaderSelection['presentation'] {
  return value === 'compact' || value === 'full';
}

function isAyah(value: unknown): value is QuranAyah {
  if (!isRecord(value) || !isAyahNumber(value.ayahNumber)) {
    return false;
  }
  if (typeof value.tajweedText !== 'string' || !Array.isArray(value.words)) {
    return false;
  }
  return value.words.every((word) => isRecord(word) && typeof word.id === 'string');
}

/**
 * Reads a stored selection back. Anything that is not exactly what was written
 * is treated as no selection at all: a stale or half-written document must never
 * put a broken selection in front of the reader.
 */
export function parseSelection(value: string | null): ReaderSelection | null {
  if (value === null || value === '') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.format !== SELECTION_FORMAT) {
    return null;
  }
  const selection = parsed.selection;
  if (!isRecord(selection) || !isSurahNumber(selection.surahNumber)) {
    return null;
  }
  if (!isPresentation(selection.presentation)) {
    return null;
  }
  const surahNumber = selection.surahNumber;
  const presentation = selection.presentation;

  if (selection.type === 'word') {
    if (!isAyah(selection.ayah) || !isRecord(selection.word) || typeof selection.word.id !== 'string') {
      return null;
    }
    return {
      type: 'word',
      surahNumber,
      ayah: selection.ayah,
      word: selection.word as unknown as QuranWord,
      presentation,
    };
  }

  if (selection.type === 'ayah') {
    if (!isAyah(selection.ayah)) {
      return null;
    }
    return { type: 'ayah', surahNumber, ayah: selection.ayah, presentation };
  }

  if (selection.type === 'range') {
    if (!Array.isArray(selection.ayahs) || selection.ayahs.length === 0) {
      return null;
    }
    if (!selection.ayahs.every(isAyah)) {
      return null;
    }
    if (!isAyahNumber(selection.startAyah) || !isAyahNumber(selection.endAyah)) {
      return null;
    }
    if (selection.startAyah > selection.endAyah) {
      return null;
    }
    return {
      type: 'range',
      surahNumber,
      ayahs: selection.ayahs,
      startAyah: selection.startAyah,
      endAyah: selection.endAyah,
      presentation,
    };
  }

  return null;
}

/** Writes the selection in the one shape parseSelection accepts. */
export function serializeSelection(selection: ReaderSelection): string {
  return JSON.stringify({
    format: SELECTION_FORMAT,
    version: SELECTION_VERSION,
    selection,
  });
}

/**
 * True when the selection covers this ayah, which is what decides whether the
 * page in front of the reader is the page the selection belongs to.
 */
export function selectionCoversAyah(
  selection: ReaderSelection,
  surahNumber: number,
  ayahNumber: number,
): boolean {
  if (selection.surahNumber !== surahNumber) {
    return false;
  }
  if (selection.type === 'range') {
    return ayahNumber >= selection.startAyah && ayahNumber <= selection.endAyah;
  }
  return selection.ayah.ayahNumber === ayahNumber;
}

export async function loadSelection(
  database: SQLiteDatabase,
): Promise<ReaderSelection | null> {
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    SELECTION_KEY,
  );
  return parseSelection(row?.value ?? null);
}

/** Stores the selection, or removes it when there is nothing selected. */
export async function saveSelection(
  database: SQLiteDatabase,
  selection: ReaderSelection | null,
): Promise<void> {
  if (selection === null) {
    await database.runAsync('DELETE FROM app_settings WHERE key = ?', SELECTION_KEY);
    return;
  }
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    SELECTION_KEY,
    serializeSelection(selection),
    new Date().toISOString(),
  );
}
