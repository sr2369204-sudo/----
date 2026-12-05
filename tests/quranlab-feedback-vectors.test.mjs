/**
 * The engine's proof: Quran Lab's published vectors, run through our build of
 * the check. Every number within the file's tolerance, every flag exactly, at
 * every set the case carries.
 *
 * A failing vector is a real answer. If one fails here, the engine is wrong;
 * the vectors are not adjusted and the comparison is not loosened.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { loadVectors, runVectors, checkHashes, runnableCases, PUBLISHED } = await import(
  '../scripts/quranlab-engine-vectors.mjs'
);
const { runFeedback } = await import('../src/features/recitation/quranlab-feedback.ts');

const file = loadVectors();

test('the vectors file is the published one, for the calibration it carries', () => {
  assert.deepEqual(checkHashes(), []);
  assert.equal(file.model.version, '4.0.0');
  assert.equal(file.model.calibration_sha256, PUBLISHED.calibration_sha256);
});

test('every published vector passes', () => {
  const runnable = runnableCases(file);
  const { results, passed, failed } = runVectors(file);
  console.log(`\n${passed}/${results.length} vectors pass`);
  for (const result of results) {
    console.log(result.ok ? `PASS ${result.id} (${result.ms} ms)` : `FAIL ${result.id}: ${result.problems.join('; ')}`);
  }
  assert.equal(results.length, runnable.length, 'every case with heads runs');
  assert.equal(failed, 0, `${failed} vector(s) failed`);
  assert.equal(passed, runnable.length);
});

test('a case with no heads, its own or through heads_from, is for the live check and is not run here', () => {
  const withoutHeads = file.cases.filter((item) => !item.heads && !item.heads_from);
  assert.ok(withoutHeads.length > 0, 'the file carries cases for the other contexts');
  const runnable = new Set(runnableCases(file).map(({ case: item }) => item.id));
  for (const item of withoutHeads) assert.equal(runnable.has(item.id), false, item.id);
});

test('no calibration, nothing flagged', () => {
  const first = runnableCases(file)[0].case;
  assert.equal(
    runFeedback(null, null, first.input, { context: first.context }),
    null,
    'no calibration means no check, not a check with thresholds of our own in its place',
  );
});
