/**
 * The lengthening and gemination table of Quran Lab's feedback engine, from the
 * quran-tajweed-phonetics dataset (built once by
 * scripts/build-quranlab-phonetics-table.py, method of sdk.quranlab.ai/docs/engine
 * and /docs/reference).
 *
 * The page calls `phoneticsFor(surah, ayah)` and spreads the result into the
 * engine's input beside the ayah's `units` and `words`:
 *
 *   const { lengthening, geminate } = phoneticsFor(surah, ayah);
 *   runFeedback({ ... , input: { units, words, lengthening, geminate } });
 */
import type { LengtheningEntry } from './quranlab-feedback';

export type PhoneticsAyah = {
  /** Engine input: each long vowel's class and counts. `rule` is the dataset rule id that gave the class. */
  lengthening: (LengtheningEntry & { rule: string })[];
  /** Engine input: path position of each geminate letter. */
  geminate: number[];
  /** Per geminate letter, the rule id its citation comes from, or null for none. */
  geminate_rule: (string | null)[];
};

export type PhoneticsTable = {
  format: string;
  rulings: Record<string, { name_ar: string; name_en: string; citation: string }>;
  rule_citations: Record<string, unknown>[];
  ayat: Record<string, PhoneticsAyah>;
};

let cached: PhoneticsTable | null = null;

/** Loads the bundled table once (about 4 MB of JSON). */
export function loadPhoneticsTable(): PhoneticsTable {
  if (!cached) cached = require('./quranlab-phonetics-table.json') as PhoneticsTable;
  return cached;
}

/** The ayah's entry, or null when the ayah is not in the table (never invented). */
export function phoneticsFor(surah: number, ayah: number, table: PhoneticsTable = loadPhoneticsTable()): PhoneticsAyah | null {
  return table.ayat[`${surah}:${ayah}`] ?? null;
}

/** The rows of rule_citations.jsonl for one rule id, in the order of `n`. */
export function citationsFor(ruleId: string, table: PhoneticsTable = loadPhoneticsTable()) {
  return table.rule_citations
    .filter((row) => row.rule_id === ruleId)
    .sort((a, b) => Number(a.n) - Number(b.n));
}
