import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { analyzeTakeAsync, analyzeTakeSteps } from '../src/features/quranlab/feedback/engine.ts';

/*
 * (adapted) The gate of the feedback engine (docs page "Prove it: the vectors"): every
 * case with heads, its own or through heads_from, run on the file's own
 * calibration, and every number compared within the file's tolerance and every
 * flag exactly. A failure here is a fault in the engine, never in the vectors.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, 'fixtures', 'quranlab-engine-vectors.v4.0.0.json');

const vectors = JSON.parse(readFileSync(FIXTURE).toString('utf8'));
const calibrationJson = vectors.calibration;
const byId = new Map(vectors.cases.map((c) => [c.id, c]));

/** A head's values as little-endian float32, decoded to double precision. */
function decodeHead(h) {
  const buf = Buffer.from(h.float32le_base64, 'base64');
  const out = new Float64Array(h.frames * h.classes);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let k = 0; k < out.length; k++) out[k] = dv.getFloat32(k * 4, true);
  return { frames: h.frames, classes: h.classes, values: out };
}

/** The case's own heads, else the heads of the case it reads. */
function headsFor(c) {
  if (c.heads) return c.heads;
  if (c.heads_from) {
    const src = byId.get(c.heads_from);
    if (src && src.heads) return src.heads;
  }
  return null;
}

/** A copy of the calibration with the case's changes applied, by dotted path. */
function calibrationWith(changes) {
  const cal = JSON.parse(calibrationJson);
  for (const key of Object.keys(changes || {})) {
    const parts = key.split('.');
    let obj = cal;
    for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
    obj[parts[parts.length - 1]] = changes[key];
  }
  return cal;
}

function headObjects(c) {
  const objs = headsFor(c);
  const heads = {};
  for (const name of Object.keys(objs)) heads[name] = decodeHead(objs[name]);
  return heads;
}

function inputFor(c) {
  return {
    heads: headObjects(c),
    calibrationJson: JSON.stringify(calibrationWith(c.calibration_changes)),
    context: c.context,
    units: c.input.units,
    words: c.input.words,
    lengthening: c.input.lengthening || [],
    geminate: c.input.geminate || [],
    preset: 'strict',
    optIn: c.opt_in || [],
  };
}

const cases = vectors.cases.filter((c) => headsFor(c) !== null);

// The cheapest case, for the tests that only need some analysis to run.
const smallest = cases.reduce((a, b) => {
  const frames = (c) => Object.values(headsFor(c))[0].frames;
  return frames(b) < frames(a) ? b : a;
});

test('the sliced engine returns exactly what the one-go engine returns, on every published vector', async () => {
  assert.ok(cases.length > 0, 'no cases with heads');
  let worst = 0;
  let yields = 0;
  for (const c of cases) {
    // The one-go result: the steps run to the end, timing the stretches
    // between two yields (this is what analyzeTake does). CPU time, not wall
    // clock: the suite runs test files in parallel, and wall clock would
    // charge this process for time other processes held the CPU.
    const steps = analyzeTakeSteps(inputFor(c));
    let last = process.cpuUsage();
    let whole;
    for (;;) {
      const next = steps.next();
      const cpu = process.cpuUsage(last);
      worst = Math.max(worst, (cpu.user + cpu.system) / 1000);
      last = process.cpuUsage();
      if (next.done) {
        whole = next.value;
        break;
      }
      yields += 1;
    }
    const sliced = await analyzeTakeAsync(inputFor(c), { sliceMs: 4 });
    assert.deepStrictEqual(sliced, whole, `${c.id}: sliced result differs`);
  }
  assert.ok(yields > cases.length * 10, `too few yields: ${yields}`);
  // A phone is several times slower than the machine that runs this test, so
  // the bound here is a fraction of the 50 ms the app must stay under.
  assert.ok(worst < 15, `longest CPU stretch between yields was ${worst.toFixed(1)} ms`);
});

test('a cancelled analysis stops at the next slice and gives null', async () => {
  let calls = 0;
  const result = await analyzeTakeAsync(inputFor(smallest), {
    sliceMs: 0,
    shouldCancel: () => {
      calls += 1;
      return true;
    },
  });
  assert.equal(result, null);
  assert.equal(calls, 1);
});

test('the async engine lets the event loop run between slices', async () => {
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
  }, 1);
  await analyzeTakeAsync(inputFor(smallest), { sliceMs: 1 });
  clearInterval(timer);
  assert.ok(ticks > 0, 'no timer ran while the analysis was in progress');
});
