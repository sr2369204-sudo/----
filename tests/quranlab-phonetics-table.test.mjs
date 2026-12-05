/**
 * The phonetics table against Quran Lab's published vectors: for every case,
 * the table's lengthening and geminate must equal the `input` the file gives
 * from the dataset join (a mutated case loses the entry and mark at its unit;
 * a probe may carry an input of its own and is not a table check).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { loadVectors } = await import('../scripts/quranlab-engine-vectors.mjs');
const { phoneticsFor } = await import('../src/features/recitation/quranlab-phonetics.ts');
const table = JSON.parse(
  readFileSync(new URL('../src/features/recitation/quranlab-phonetics-table.json', import.meta.url), 'utf8'),
);
const file = loadVectors();

test('the table covers all 6,236 ayat', () => {
  assert.equal(Object.keys(table.ayat).length, 6236);
  assert.equal(phoneticsFor(1, 1, table).geminate.length, 3);
});

test('every vector case input equals the table', () => {
  let checked = 0, entries = 0, marks = 0;
  for (const c of file.cases) {
    const mine = phoneticsFor(c.ayah[0], c.ayah[1], table);
    let lengthening = mine.lengthening.map(({ unit, class: cls, scoring }) => ({ unit, class: cls, scoring }));
    let geminate = [...mine.geminate];
    if (c.kind === 'mutated') {
      lengthening = lengthening.filter((e) => e.unit !== c.mutation.unit);
      geminate = geminate.filter((g) => g !== c.mutation.unit);
    }
    if (c.id.endsWith('/lengthening_muttasil')) continue; // a probe: its input is its own
    assert.deepEqual(c.input.lengthening, lengthening, `${c.clip} ${c.ayah} ${c.kind} lengthening`);
    assert.deepEqual(c.input.geminate, geminate, `${c.clip} ${c.ayah} ${c.kind} geminate`);
    checked++; entries += lengthening.length; marks += geminate.length;
  }
  console.log(`\n${checked} cases: ${entries} lengthening entries and ${marks} geminate marks match`);
  assert.ok(checked > 0);
});
