#!/usr/bin/env node
/**
 * Quran Lab's published engine vectors, run through our build of the check.
 *
 * The docs' unit test, offline: for every case that carries heads (its own or
 * through `heads_from`), run the engine on them with the file's calibration,
 * changed as the case says, its input and its opt_in, and compare every number
 * within the file's tolerance and every flag exactly.
 *
 *   node --experimental-strip-types scripts/quranlab-engine-vectors.mjs
 *
 * The file is the one whose `calibration_sha256` equals the sha256 of the
 * calibration we load: for TajweedFormer V4 4.0.0, 747b7b4c... The harness
 * checks both hashes before it trusts a number in it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runFeedback } from '../src/features/recitation/quranlab-feedback.ts';

export const VECTORS_PATH = fileURLToPath(
  new URL('../tests/fixtures/quranlab-engine-vectors-747b7b4c.json', import.meta.url),
);

/** The file as the index at https://sdk.quranlab.ai/engine-vectors/index.json publishes it. */
export const PUBLISHED = {
  url: 'https://sdk.quranlab.ai/engine-vectors/747b7b4cff040efbd46b2ef709f9344c35771b109a4ca1bee1e52b65a5bd991c.json',
  calibration_sha256: '747b7b4cff040efbd46b2ef709f9344c35771b109a4ca1bee1e52b65a5bd991c',
  sha256: 'b4a4f6b9b78cfd11d91009ef5f953de97adba03f8f4eae6c1860ba2d337199a2',
  bytes: 1841377,
};

/** The tolerance the file publishes, per value (docs: "the unit test"). */
const TOLERANCE = {
  llr_log_probs: 0.001,
  llr_inter1: 0.001,
  fused: 0.001,
  ratio: 0.001,
  p_burst: 0.0001,
  p_held: 0.0001,
};

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** A head's `float32le_base64` is `frames` rows of `classes` numbers, row by row. */
export function decodeHead(raw) {
  const buffer = Buffer.from(raw.float32le_base64, 'base64');
  const values = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
  return { frames: raw.frames, classes: raw.classes, values };
}

function setPath(object, path, value) {
  const parts = path.split('.');
  let at = object;
  for (const part of parts.slice(0, -1)) at = at[part];
  at[parts[parts.length - 1]] = value;
}

/**
 * Walks the case's answer against ours. A `label` is for reading, not proof:
 * the vectors say to compare `alternative`. Everything else must match, the
 * numbers within the file's tolerance and the rest exactly.
 */
function compare(label, mine, theirs, key, problems) {
  if (key === 'label') return;
  if (typeof theirs === 'number' && typeof mine === 'number') {
    const tolerance = TOLERANCE[key] ?? 0;
    if (!(Math.abs(mine - theirs) <= tolerance)) {
      problems.push(`${label}: ours ${mine} theirs ${theirs}`);
    }
    return;
  }
  if (Array.isArray(theirs)) {
    if (!Array.isArray(mine) || mine.length !== theirs.length) {
      problems.push(`${label}: ours ${JSON.stringify(mine)} theirs ${JSON.stringify(theirs)}`);
      return;
    }
    theirs.forEach((item, index) => compare(`${label}[${index}]`, mine[index], item, key, problems));
    return;
  }
  if (theirs && typeof theirs === 'object') {
    const mineKeys = Object.keys(mine ?? {}).sort();
    const theirKeys = Object.keys(theirs).sort();
    if (JSON.stringify(mineKeys) !== JSON.stringify(theirKeys)) {
      problems.push(`${label}: keys ours ${mineKeys} theirs ${theirKeys}`);
      return;
    }
    for (const child of theirKeys) compare(`${label}.${child}`, mine[child], theirs[child], child, problems);
    return;
  }
  if (mine !== theirs) problems.push(`${label}: ours ${JSON.stringify(mine)} theirs ${JSON.stringify(theirs)}`);
}

export function loadVectors(path = VECTORS_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Two hashes decide whether the numbers mean anything: the file is the one the
 * index publishes, and the calibration text inside it is the calibration the
 * thresholds belong to.
 */
export function checkHashes(text = readFileSync(VECTORS_PATH, 'utf8')) {
  const problems = [];
  const file = JSON.parse(text);
  if (Buffer.byteLength(text, 'utf8') !== PUBLISHED.bytes) {
    problems.push(`the file is ${Buffer.byteLength(text, 'utf8')} bytes, not the published ${PUBLISHED.bytes}`);
  }
  const fileHash = sha256(text);
  if (fileHash !== PUBLISHED.sha256) {
    problems.push(`the file hashes to ${fileHash}, not the published ${PUBLISHED.sha256}`);
  }
  const calibrationHash = sha256(file.calibration);
  if (calibrationHash !== PUBLISHED.calibration_sha256) {
    problems.push(`its calibration text hashes to ${calibrationHash}, not ${PUBLISHED.calibration_sha256}`);
  }
  if (file.model?.calibration_sha256 !== calibrationHash) {
    problems.push('the model block names another calibration than the text it carries');
  }
  return problems;
}

/** Every case the offline unit test can run: it has heads, its own or through `heads_from`. */
export function runnableCases(file) {
  const byId = new Map(file.cases.map((item) => [item.id, item]));
  return file.cases
    .map((item) => {
      const source = item.heads ? item : item.heads_from ? byId.get(item.heads_from) : null;
      return source && source.heads ? { case: item, heads: source.heads } : null;
    })
    .filter(Boolean);
}

export function runVectors(file = loadVectors()) {
  const results = [];
  for (const { case: testCase, heads: rawHeads } of runnableCases(file)) {
    const calibration = JSON.parse(file.calibration);
    for (const [path, value] of Object.entries(testCase.calibration_changes ?? {})) {
      setPath(calibration, path, value);
    }
    const heads = {
      log_probs: decodeHead(rawHeads.log_probs),
      inter1_log_probs: decodeHead(rawHeads.inter1_log_probs),
      timing_log_probs: decodeHead(rawHeads.timing_log_probs),
      attr_qalqalah: decodeHead(rawHeads.attr_qalqalah),
      gem: decodeHead(rawHeads.gem),
    };
    const began = Date.now();
    const actual = runFeedback(heads, calibration, testCase.input, {
      context: testCase.context,
      optIn: testCase.opt_in ?? [],
    });
    const ms = Date.now() - began;
    const problems = [];
    if (!actual) {
      problems.push('the engine returned nothing');
    } else {
      for (const key of ['path', 'path_word', 'sites', 'words', 'spans', 'madd', 'qalqalah', 'gemination', 'must_flag']) {
        compare(key, actual[key], testCase[key], key, problems);
      }
    }
    results.push({ id: testCase.id, kind: testCase.kind, context: testCase.context, ok: problems.length === 0, problems, ms });
  }
  return {
    results,
    passed: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    cases: file.cases.length,
  };
}

function main() {
  const text = readFileSync(VECTORS_PATH, 'utf8');
  const hashProblems = checkHashes(text);
  const file = JSON.parse(text);
  if (hashProblems.length > 0) {
    console.error('the vectors file failed its own check:');
    for (const problem of hashProblems) console.error(' ', problem);
    process.exit(2);
  }
  console.log(
    `${file.model.id} ${file.model.version}, calibration ${file.model.calibration_sha256.slice(0, 8)}, ` +
      `${file.cases.length} cases, ${runnableCases(file).length} with heads`,
  );
  const { results, passed, failed } = runVectors(file);
  for (const result of results) {
    if (result.ok) {
      console.log(`PASS ${result.id} (${result.ms} ms)`);
    } else {
      console.log(`FAIL ${result.id} (${result.ms} ms), ${result.problems.length} mismatches`);
      for (const problem of result.problems) console.log(`     ${problem}`);
    }
  }
  console.log(`\n${passed} pass, ${failed} fail`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv[1] && process.argv[1].endsWith('quranlab-engine-vectors.mjs')) main();
