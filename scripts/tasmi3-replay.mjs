#!/usr/bin/env node
/**
 * Replays one take offline through the app's own live comparison.
 *
 * It takes the letters the heard box prints (spaces or newlines, no word
 * boundaries), the scope and the page, builds the reference the same way the
 * take does, and runs createAligner/feedAligner over it. For every reference
 * word it prints the verdict, the sounds the aligner gave it, and the page word
 * it would be painted on, so a red can be explained without the phone.
 *
 *   node --experimental-strip-types scripts/tasmi3-replay.mjs \
 *     --surah 113 --from 1 --to 5 --heard-file /tmp/heard.txt
 *
 * Options:
 *   --heard "..."        the letters, inline
 *   --heard-file PATH    the letters, one or more lines
 *   --surah N --from A --to B
 *   --page N             skip the lookup and use this page number
 *   --page-json PATH     a saved /verses/by_page payload instead of the network
 *   --reference PATH     real reference units: [{"ayah":1,"units":[...]}, ...]
 *   --vowel-waw-yeh      read every و and ي as a long vowel, not a consonant
 *   --bar-between-ayahs  put a word bar between the ayat, which is what the
 *                        reference of a single ayah has at its edges
 */
import fs from 'node:fs';

import {
  WORD_BAR,
  TOKEN_LETTERS,
  createAligner,
  expectedWords,
  feedAligner,
  heardPath,
  isWordJudged,
  isWordWrong,
  lettersOfText,
  mapWords,
} from '../src/features/quranlab/feedback/live-compare.ts';

const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const surah = Number(arg('surah', 113));
const fromAyah = Number(arg('from', 1));
const toAyah = Number(arg('to', 5));
const vowelWawYeh = flag('vowel-waw-yeh');
const barBetweenAyahs = flag('bar-between-ayahs');

const LETTER_TO_ID = new Map();
TOKEN_LETTERS.forEach((letter, id) => {
  if (id >= 2 && id <= 29 && letter.length === 1 && !LETTER_TO_ID.has(letter)) {
    LETTER_TO_ID.set(letter, id);
  }
});
const HAMZA = 'أإآؤئء';
const LONG_VOWELS = 'ٱاى';

/**
 * The box prints one token per space: a consonant as its Arabic letter, a nasal
 * as ں, a short vowel as a i u and a long one as aa ii uu. Those are the model's
 * own 38 tokens, so they map back to their ids directly.
 */
const NAME_TO_ID = new Map();
TOKEN_LETTERS.forEach((name, id) => {
  if (id >= 2 && name.length > 0 && !NAME_TO_ID.has(name)) NAME_TO_ID.set(name, id);
});
NAME_TO_ID.set('ں', 30);
NAME_TO_ID.set('ن', 26);

/** The sounds of one word of Uthmani text, in the model's own ids. */
function wordSounds(text) {
  const out = [];
  for (const ch of String(text ?? '')) {
    if (HAMZA.includes(ch)) {
      out.push(LETTER_TO_ID.get('ء'));
      continue;
    }
    if (ch === 'ة') {
      out.push(LETTER_TO_ID.get('ه'));
      continue;
    }
    if (LONG_VOWELS.includes(ch)) continue;
    if ((ch === 'و' || ch === 'ي') && vowelWawYeh) continue;
    const id = LETTER_TO_ID.get(ch);
    if (id !== undefined) out.push(id);
  }
  return out;
}

/** The letters of the box, as the ids the native module would have sent. */
function heardTokens(letters) {
  const tokens = [];
  const dropped = [];
  const spaced = letters.trim().split(/\s+/);
  const isTokenStream = spaced.length > 1 && spaced.every((part) => NAME_TO_ID.has(part) || part.length === 1);
  if (isTokenStream) {
    for (const part of spaced) {
      const id = NAME_TO_ID.get(part);
      if (id === undefined) {
        dropped.push(part);
        continue;
      }
      tokens.push({ id });
    }
    return { tokens, dropped };
  }
  for (const ch of letters.replace(/\s+/g, '')) {
    if (HAMZA.includes(ch)) {
      tokens.push({ id: LETTER_TO_ID.get('ء') });
      continue;
    }
    if (ch === 'ة') {
      tokens.push({ id: LETTER_TO_ID.get('ه') });
      continue;
    }
    if (LONG_VOWELS.includes(ch)) {
      dropped.push(ch);
      continue;
    }
    if ((ch === 'و' || ch === 'ي') && vowelWawYeh) {
      dropped.push(ch);
      continue;
    }
    const id = LETTER_TO_ID.get(ch);
    if (id === undefined) {
      dropped.push(ch);
      continue;
    }
    tokens.push({ id });
  }
  return { tokens, dropped };
}

async function pageWords() {
  const pageJson = arg('page-json');
  let payload;
  if (pageJson) {
    payload = JSON.parse(fs.readFileSync(pageJson, 'utf8'));
  } else {
    const pageArg = arg('page');
    let page = pageArg ? Number(pageArg) : null;
    if (page === null) {
      const byKey = await fetch(
        `https://api.qurancdn.com/api/qdc/verses/by_key/${surah}:${fromAyah}?language=ar&mushaf=19&words=true&word_fields=text_uthmani&per_page=1`,
      ).then((response) => response.json());
      page = byKey?.verse?.page_number ?? null;
    }
    if (page === null) throw new Error('no page number: pass --page or --page-json');
    payload = await fetch(
      `https://api.qurancdn.com/api/qdc/verses/by_page/${page}?language=ar&mushaf=19&words=true&word_fields=text_uthmani&per_page=300`,
    ).then((response) => response.json());
  }
  const ayahs = [];
  for (const verse of payload.verses ?? []) {
    const [s, a] = String(verse.verse_key).split(':').map(Number);
    if (s !== surah || a < fromAyah || a > toAyah) continue;
    const words = (verse.words ?? [])
      .filter((word) => word.char_type_name === 'word')
      .map((word) => word.text_uthmani);
    ayahs.push({ ayah: a, words });
  }
  ayahs.sort((left, right) => left.ayah - right.ayah);
  return ayahs;
}

function referenceFrom(ayahs) {
  const override = arg('reference');
  const perAyah = ayahs.map((ayah) => {
    if (!override) {
      return {
        ayah: ayah.ayah,
        units: ayah.words.flatMap((word, index) =>
          index === 0 ? wordSounds(word) : [WORD_BAR, ...wordSounds(word)],
        ),
      };
    }
    const given = JSON.parse(fs.readFileSync(override, 'utf8'));
    const found = given.find((entry) => entry.ayah === ayah.ayah);
    return { ayah: ayah.ayah, units: found ? found.units : [] };
  });
  return perAyah;
}

/** The units the take hands the aligner: the ayat joined the way it joins them. */
function joinedUnits(perAyah) {
  const units = [];
  perAyah.forEach((entry, index) => {
    if (index > 0 && barBetweenAyahs) units.push(WORD_BAR);
    units.push(...entry.units);
  });
  return units;
}

const inline = arg('heard');
const file = arg('heard-file');
const heardText = inline ?? (file ? fs.readFileSync(file, 'utf8') : '');
if (!heardText.trim()) {
  console.error('Nothing to replay: pass --heard "..." or --heard-file PATH.');
  process.exit(2);
}

const ayahs = await pageWords();
if (ayahs.length === 0) {
  console.error('The page has no ayah of that scope.');
  process.exit(2);
}
const perAyah = referenceFrom(ayahs);
const units = joinedUnits(perAyah);
const pageCounts = ayahs.map((entry) => entry.words.length);
const flatPage = ayahs.flatMap((entry) => entry.words);
const pageSlices = [];
{
  let start = 0;
  ayahs.forEach((entry, index) => {
    pageSlices.push({ ayah: entry.ayah, start, count: pageCounts[index] });
    start += pageCounts[index];
  });
}

const { tokens, dropped } = heardTokens(heardText);
const heard = heardPath(tokens, tokens.length) ?? [];

const aligner = createAligner(units, pageCounts);
if (!aligner) {
  console.error('The reference has no sounds.');
  process.exit(2);
}

// Feed one sound at a time so each sound can be attributed to the word that
// took it, using the app's own feedAligner and nothing else.
const attributed = aligner.hits.map(() => []);
for (let i = 1; i <= heard.length; i += 1) {
  const hitsBefore = aligner.hits.slice();
  const diffBefore = aligner.diff.slice();
  feedAligner(aligner, heard.slice(0, i), aligner.heard, false);
  for (let w = 0; w < aligner.hits.length; w += 1) {
    const letter = TOKEN_LETTERS[heard[i - 1]] ?? heard[i - 1];
    if (aligner.hits[w] !== hitsBefore[w]) attributed[w].push(`+${letter}`);
    else if (aligner.diff[w] !== diffBefore[w]) attributed[w].push(`-${letter}`);
  }
}

// The page word of every reference word, per ayah, the way the take maps them.
// The take ends: the newest sound is decided with the sounds after it.
feedAligner(aligner, heard, aligner.heard, true);

const map = [];
{
  let pageStart = 0;
  for (let a = 0; a < perAyah.length; a += 1) {
    const expected = expectedWords(perAyah[a].units).map((word) =>
      word.map((id) => TOKEN_LETTERS[id]).join(''),
    );
    const pageLetters = ayahs[a].words.slice(0, pageCounts[a]).map(lettersOfText);
    for (const index of mapWords(expected, pageLetters)) {
      map.push(index < 0 ? -1 : pageStart + index);
    }
    pageStart += pageCounts[a];
  }
}

// The live path judges a word as soon as the sound has passed it, so a word can
// be coloured on a prefix of the stream. --live replays that: the stream grows
// one sound at a time and the first verdict each word gets is kept.
const firstVerdict = new Map();
if (flag('live')) {
  const live = createAligner(units, pageCounts);
  for (let i = 1; i <= heard.length; i += 1) {
    feedAligner(live, heard.slice(0, i), live.heard, i === heard.length);
    for (let w = 0; w < live.hits.length; w += 1) {
      if (firstVerdict.has(w)) continue;
      if (isWordWrong(live, w)) firstVerdict.set(w, live.hits[w] === 0 ? 'RED none' : 'RED diff');
      else if (isWordJudged(live, w)) firstVerdict.set(w, 'ok');
    }
  }
}

const referenceWords = expectedWords(units);
const lines = [];
lines.push(`scope ${surah}:${fromAyah}-${toAyah}`);
lines.push(
  `reference: ${perAyah.length} ayat, ${referenceWords.length} words (per ayah ${perAyah.map((entry) => expectedWords(entry.units).length).join(',')})`,
);
lines.push(`page: ${flatPage.length} words (per ayah ${pageCounts.join(',')}) | map entries ${map.length}`);
lines.push(
  `reference sounds ${aligner.path.length} | heard sounds ${heard.length} | letters dropped ${dropped.length ? dropped.join('') : 'none'}`,
);
lines.push(`ayah boundaries at reference sound ${[...aligner.boundaries].join(',') || 'none'}`);
lines.push(`words reached ${aligner.reached} of ${aligner.hits.length} | resyncs ${aligner.resyncs}`);
lines.push('');
lines.push('word  ref-sounds   page-word        verdict   hits/diff  sounds the aligner gave it');
for (let word = 0; word < referenceWords.length; word += 1) {
  const start = word === 0 ? 0 : aligner.wordEnd[word - 1];
  const end = aligner.wordEnd[word];
  const sounds = aligner.path.slice(start, end).map((id) => TOKEN_LETTERS[id]).join('');
  const pageWord = map[word] ?? -1;
  const pageText = pageWord >= 0 ? (flatPage[pageWord] ?? '?') : 'none';
  const verdict = isWordWrong(aligner, word)
    ? aligner.hits[word] === 0
      ? 'RED none'
      : 'RED diff'
    : isWordJudged(aligner, word)
      ? 'ok'
      : '-';
  lines.push(
    `${String(word).padStart(3)}   ${sounds.padEnd(11)} ${String(pageWord).padStart(4)} ${pageText.padEnd(14)} ${verdict.padEnd(9)} ${String(aligner.hits[word])}/${String(aligner.diff[word])}      ${(flag('live') ? `live:${firstVerdict.get(word) ?? '-'} ` : '')}${attributed[word].join(' ')}`,
  );
}
console.log(lines.join('\n'));
