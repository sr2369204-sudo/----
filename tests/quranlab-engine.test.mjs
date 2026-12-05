import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { analyzeTake, flaggedSites } from '../src/features/quranlab/feedback/engine.ts';

/*
 * The gate of the feedback engine (docs page "Prove it: the vectors"): every
 * case with heads, its own or through heads_from, run on the file's own
 * calibration, and every number compared within the file's tolerance and every
 * flag exactly. A failure here is a fault in the engine, never in the vectors.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, 'fixtures', 'quranlab-engine-vectors.v4.0.0.json');

const EXPECTED_SHA256 = 'b4a4f6b9b78cfd11d91009ef5f953de97adba03f8f4eae6c1860ba2d337199a2';
const EXPECTED_BYTES = 1841377;

const raw = readFileSync(FIXTURE);
const vectors = JSON.parse(raw.toString('utf8'));
const TOL = vectors.tolerance;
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

function run(c) {
  return analyzeTake({
    heads: headObjects(c),
    calibrationJson: JSON.stringify(calibrationWith(c.calibration_changes)),
    context: c.context,
    units: c.input.units,
    words: c.input.words,
    lengthening: c.input.lengthening || [],
    geminate: c.input.geminate || [],
    preset: 'strict',
    optIn: c.opt_in || [],
  });
}

function approx(actual, expected, tol, msg) {
  if (expected === null || expected === undefined) {
    assert.ok(actual === null || actual === undefined, `${msg}: got ${actual}, want null`);
    return;
  }
  assert.equal(typeof actual, 'number', `${msg}: got ${actual} (not a number)`);
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: got ${actual}, want ${expected} (tol ${tol})`);
}

const cases = vectors.cases.filter((c) => headsFor(c) !== null);

test('the published vectors match their sha256', () => {
  assert.equal(raw.length, EXPECTED_BYTES, 'fixture byte length');
  assert.equal(createHash('sha256').update(raw).digest('hex'), EXPECTED_SHA256, 'fixture sha256');
});

test('the engine reproduces every case with heads', () => {
  assert.ok(cases.length > 0, 'no cases with heads');
  for (const c of cases) {
    let res;
    try {
      res = run(c);
    } catch (e) {
      assert.fail(`${c.id}: ${(e && e.stack) || e}`);
    }

    // Step 1/10: the path, the word of each unit and the spans (exact).
    assert.deepEqual(res.path, c.path, `${c.id} path`);
    assert.deepEqual(res.pathWord, c.path_word, `${c.id} path_word`);
    assert.deepEqual(res.spans, c.spans, `${c.id} spans`);

    // Steps 4-9: the sites, their classes and their flags at every set.
    assert.equal(res.sites.length, c.sites.length, `${c.id} site count`);
    for (let k = 0; k < c.sites.length; k++) {
      const exp = c.sites[k];
      const got = res.sites[k];
      const tag = `${c.id} site[${k}]`;
      assert.equal(got.index, exp.i, `${tag} i`);
      assert.deepEqual(got.window, exp.window, `${tag} window`);
      assert.equal(got.word, exp.word, `${tag} word`);
      const gotClasses = new Map(got.classes.map((e) => [e.siteClass, e]));
      const names = Object.keys(exp.classes);
      assert.equal(got.classes.length, names.length, `${tag} class count`);
      for (const cls of names) {
        const ee = exp.classes[cls];
        const ge = gotClasses.get(cls);
        assert.ok(ge, `${tag} class ${cls} missing`);
        assert.deepEqual(ge.alternative, ee.alternative, `${tag} ${cls} alternative`);
        assert.equal(ge.label, ee.label, `${tag} ${cls} label`);
        approx(ge.llrLogProbs, ee.llr_log_probs, TOL.llr, `${tag} ${cls} llr_log_probs`);
        approx(ge.llrInter1, ee.llr_inter1, TOL.llr, `${tag} ${cls} llr_inter1`);
        approx(ge.fused, ee.fused, TOL.llr, `${tag} ${cls} fused`);
      }
      for (const set of Object.keys(exp.flagged)) {
        assert.deepEqual(got.flagged[set], exp.flagged[set].classes, `${tag} flagged.${set}.classes`);
        assert.equal(got.flaggedSiteClass[set], exp.flagged[set].site_class, `${tag} flagged.${set}.site_class`);
      }
    }

    // Step 14: the per-word readout.
    assert.equal(res.words.length, c.words.length, `${c.id} word count`);
    for (let k = 0; k < c.words.length; k++) {
      const exp = c.words[k];
      const got = res.words[k];
      const tag = `${c.id} word[${k}]`;
      assert.equal(got.index, exp.word, `${tag} index`);
      approx(got.fused, exp.fused, TOL.llr, `${tag} fused`);
      assert.equal(got.label, exp.label, `${tag} label`);
      assert.equal(got.wordClass, exp.class, `${tag} class`);
      for (const set of Object.keys(exp.flagged)) assert.equal(got.flagged[set], exp.flagged[set], `${tag} flagged.${set}`);
    }

    // Step 11: lengthening.
    approx(res.maddMedian, c.madd.short_vowel_median_frames, 1e-9, `${c.id} madd median`);
    assert.equal(res.madd.length, c.madd.items.length, `${c.id} madd count`);
    for (let k = 0; k < c.madd.items.length; k++) {
      const exp = c.madd.items[k];
      const got = res.madd[k];
      const tag = `${c.id} madd[${k}]`;
      assert.equal(got.index, exp.i, `${tag} i`);
      assert.equal(got.maddClass, exp.class, `${tag} class`);
      assert.deepEqual(got.scoring, exp.scoring, `${tag} scoring`);
      assert.equal(got.aaredAtStop, exp.aared_at_stop, `${tag} aared_at_stop`);
      approx(got.ratio, exp.ratio, TOL.ratio, `${tag} ratio`);
      for (const set of Object.keys(exp.count)) approx(got.counts[set], exp.count[set], 1e-9, `${tag} count.${set}`);
      for (const set of Object.keys(exp.flagged)) assert.equal(got.flagged[set], exp.flagged[set], `${tag} flagged.${set}`);
    }

    // Step 12: qalqalah.
    assert.equal(res.qalqalah.length, c.qalqalah.length, `${c.id} qalqalah count`);
    for (let k = 0; k < c.qalqalah.length; k++) {
      const exp = c.qalqalah[k];
      const got = res.qalqalah[k];
      const tag = `${c.id} qalqalah[${k}]`;
      assert.equal(got.index, exp.i, `${tag} i`);
      approx(got.pBurst, exp.p_burst, TOL.probability, `${tag} p_burst`);
      for (const set of Object.keys(exp.flagged)) assert.equal(got.flagged[set], exp.flagged[set], `${tag} flagged.${set}`);
    }

    // Step 13: gemination.
    assert.equal(res.gemination.length, c.gemination.length, `${c.id} gemination count`);
    for (let k = 0; k < c.gemination.length; k++) {
      const exp = c.gemination[k];
      const got = res.gemination[k];
      const tag = `${c.id} gemination[${k}]`;
      assert.equal(got.index, exp.i, `${tag} i`);
      approx(got.pHeld, exp.p_held, TOL.probability, `${tag} p_held`);
      for (const set of Object.keys(exp.flagged)) assert.equal(got.flagged[set], exp.flagged[set], `${tag} flagged.${set}`);
    }

    // The must-flag list, per set.
    for (const set of Object.keys(c.must_flag)) {
      const want = c.must_flag[set].map(([i, cls]) => `${i}:${cls}`);
      assert.deepEqual(res.mustFlag[set], want, `${c.id} must_flag.${set}`);
    }
  }
});

test('flaggedSites returns the strict site flags the vectors mark', () => {
  for (const c of cases) {
    const flags = flaggedSites(run(c), 'strict');
    assert.deepEqual(
      flags.map((f) => [f.index, f.siteClass]),
      c.must_flag.strict,
      `${c.id} flaggedSites vs must_flag`,
    );
    for (const f of flags) {
      const site = c.sites.find((s) => s.i === f.index);
      assert.ok(site, `${c.id} flaggedSites site ${f.index} not in the vectors`);
      assert.ok(site.classes[f.siteClass], `${c.id} flaggedSites class ${f.siteClass} not in the vectors`);
      assert.deepEqual(f.alternative, site.classes[f.siteClass].alternative, `${c.id} flaggedSites alternative ${f.index}:${f.siteClass}`);
    }
  }
});
