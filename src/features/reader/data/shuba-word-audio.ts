/**
 * Where the word sounds of رواية شعبة عن عاصم come from.
 *
 * One file per surah, the recording of صابر عبد الحكم that the word timings in
 * `shuba-word-timings.ts` were measured on. way2quran is used here rather than
 * mp3quran, which the recitation player streams: it is the same performance,
 * but mp3quran's copies run up to half a second apart from it in the long
 * surahs, and a word would then play from slightly before its own sound. The
 * files answer byte-range requests, so the player can open a 106 MB surah and
 * read only around the word it was asked for.
 *
 * The file names are not uniform: the folder holds `6.mp3` and `31.mp3`…
 * `99.mp3` without leading zeros, and three digits everywhere else. The list is
 * copied from the release's own `catalog.json` so no rule is guessed.
 */

const AUDIO_BASE = 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim';

/** File name of each surah, in order: index 0 is سورة الفاتحة. */
const FILE_NAMES: readonly string[] = [
  '001', '002', '003', '004', '005', '6', '007', '008', '009', '010',
  '011', '012', '013', '014', '015', '016', '017', '018', '019', '020',
  '021', '022', '023', '024', '025', '026', '027', '028', '029', '030',
  '31', '32', '33', '34', '35', '36', '37', '38', '39', '40',
  '41', '42', '43', '44', '45', '46', '47', '48', '49', '50',
  '51', '52', '53', '54', '55', '56', '57', '58', '59', '60',
  '61', '62', '63', '64', '65', '66', '67', '68', '69', '70',
  '71', '72', '73', '74', '75', '76', '77', '78', '79', '80',
  '81', '82', '83', '84', '85', '86', '87', '88', '89', '90',
  '91', '92', '93', '94', '95', '96', '97', '98', '99', '100',
  '101', '102', '103', '104', '105', '106', '107', '108', '109', '110',
  '111', '112', '113', '114',
];

/** The whole-surah recording a word of that surah is played from. */
export function shubaWordAudioUrl(surahNumber: number): string {
  const name = FILE_NAMES[surahNumber - 1];
  return `${AUDIO_BASE}/${name}.mp3`;
}
