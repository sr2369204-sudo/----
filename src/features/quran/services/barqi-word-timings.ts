import type { AyahTimeSpan, AyahWordTiming } from './content-provider';

/**
 * The recording of «رمضان ١٤٤٦» by محمد زاهر البارقي, the whole mushaf as one
 * file per surah on archive.org. Its word spans were measured on these exact
 * files, so the reciter plays them and nothing else.
 *
 * The files are not named `001.mp3`…`114.mp3` (only 002 is), so the URL of
 * every surah is listed here instead of a folder.
 */
export const BARQI_RECORDING = {
  /** The id this reciter takes in the timed-reciter list. */
  timingId: 901,
  name: 'محمد زاهر البارقي',
  style: 'حفص عن عاصم · رمضان ١٤٤٦',
  /** One URL per surah, index 0 being سورة الفاتحة. */
  surahUrls: [
  'https://archive.org/download/002-1446/001%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D8%A7%D8%AA%D8%AD%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/002.mp3',
  'https://archive.org/download/002-1446/003%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/004%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%B3%D8%A7%D8%A1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/005%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%A7%D8%A6%D8%AF%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/006%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D9%86%D8%B9%D8%A7%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/007%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D8%B9%D8%B1%D8%A7%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/008%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A3%D9%86%D9%81%D8%A7%D9%84.mp3',
  'https://archive.org/download/002-1446/009%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D9%88%D8%A8%D8%A9%20.mp3',
  'https://archive.org/download/002-1446/010%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%8A%D9%88%D9%86%D8%B3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/011%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%87%D9%88%D8%AF.mp3',
  'https://archive.org/download/002-1446/012%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%8A%D9%88%D8%B3%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/013%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B1%D8%B9%D8%AF%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/014%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D8%A8%D8%B1%D8%A7%D9%87%D9%8A%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/015%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%AC%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/016%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%AD%D9%84%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/017%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D8%B3%D8%B1%D8%A7%D8%A1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/018%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%83%D9%87%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/019%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%85%D8%B1%D9%8A%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/020%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%B7%D9%87%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9.mp3',
  'https://archive.org/download/002-1446/021%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D9%86%D8%A8%D9%8A%D8%A7%D8%A1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/022%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%AC%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/023%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%A4%D9%85%D9%86%D9%88%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/024%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D9%88%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/025%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D8%B1%D9%82%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/026%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B4%D8%B9%D8%B1%D8%A7%D8%A1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/027%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D9%85%D9%84%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/028%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D8%B5%D8%B5%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/029%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B9%D9%86%D9%83%D8%A8%D9%88%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/030%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B1%D9%88%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/031%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%84%D9%82%D9%85%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/032%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B3%D8%AC%D8%AF%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/033%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D8%AD%D8%B2%D8%A7%D8%A8%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/034%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%B3%D8%A8%D8%A7%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/035%20%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%81%D8%A7%D8%B7%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/036%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%8A%D8%B3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/037%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B5%D8%A7%D9%81%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/038%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%B5%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/039%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B2%D9%85%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/040%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%BA%D8%A7%D9%81%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/041%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%81%D8%B5%D9%84%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/042%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B4%D9%88%D8%B1%D9%89%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/043%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B2%D8%AE%D8%B1%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/044%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AF%D8%AE%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/045%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AC%D8%A7%D8%AB%D9%8A%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/046%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A3%D8%AD%D9%82%D8%A7%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/047%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%85%D8%AD%D9%85%D8%AF%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/048%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D8%AA%D8%AD%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/049%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%AC%D8%B1%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/050%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/051%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B0%D8%A7%D8%B1%D9%8A%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/052%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B7%D9%88%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/053%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%AC%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/054%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D9%85%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/055%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B1%D8%AD%D9%85%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/056%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%88%D8%A7%D9%82%D8%B9%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/057%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%AF%D9%8A%D8%AF%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/058%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%AC%D8%A7%D8%AF%D9%84%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/059%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%B4%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/060%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D9%85%D8%AA%D8%AD%D9%86%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/061%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B5%D9%81%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/062%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AC%D9%85%D8%B9%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/063%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D9%86%D8%A7%D9%81%D9%82%D9%88%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/064%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D8%BA%D8%A7%D8%A8%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/065%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B7%D9%84%D8%A7%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/066%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D8%AD%D8%B1%D9%8A%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/067%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D9%84%D9%83%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/068%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D9%84%D9%85%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/069%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AD%D8%A7%D9%82%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/070%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%B9%D8%A7%D8%B1%D8%AC%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/071%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%86%D9%88%D8%AD%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/072%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AC%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/073%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%B2%D9%85%D9%84%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/074%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%AF%D8%AB%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/075%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D9%8A%D8%A7%D9%85%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/076%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A7%D9%86%D8%B3%D8%A7%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/077%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%B1%D8%B3%D9%84%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/078%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%A8%D8%A3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/079%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%A7%D8%B2%D8%B9%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/080%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%B9%D8%A8%D8%B3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/081%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D9%83%D9%88%D9%8A%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/082%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A5%D9%86%D9%81%D8%B7%D8%A7%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/083%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%B7%D9%81%D9%81%D9%8A%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/084%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A5%D9%86%D8%B4%D9%82%D8%A7%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/085%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A8%D8%B1%D9%88%D8%AC%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/086%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B7%D8%A7%D8%B1%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/087%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A3%D8%B9%D9%84%D9%89%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/088%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%BA%D8%A7%D8%B4%D9%8A%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/089%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D8%AC%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/090%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A8%D9%84%D8%AF%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/091%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B4%D9%85%D8%B3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/092%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%84%D9%8A%D9%84%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/093%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B6%D8%AD%D9%89%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/094%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B4%D8%B1%D8%AD%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/095%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D9%8A%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/096%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B9%D9%84%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/097%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D8%AF%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/098%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A8%D9%8A%D9%86%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/099%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B2%D9%84%D8%B2%D9%84%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/100%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B9%D8%A7%D8%AF%D9%8A%D8%A7%D8%AA%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/101%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%82%D8%A7%D8%B1%D8%B9%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/102%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D9%83%D8%A7%D8%AB%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/103%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B9%D8%B5%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/104%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%87%D9%85%D8%B2%D8%A9%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/105%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D9%8A%D9%84%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/106%20%D8%B3%D9%88%D8%B1%D8%A9%20%D9%82%D8%B1%D9%8A%D8%B4%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/107%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%A7%D8%B9%D9%88%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/108%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%83%D9%88%D8%AB%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/109%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%83%D8%A7%D9%81%D8%B1%D9%88%D9%86%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/110%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%B5%D8%B1%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/111%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%B3%D8%AF%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/112%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%A5%D8%AE%D9%84%D8%A7%D8%B5%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/113%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%81%D9%84%D9%82%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3',
  'https://archive.org/download/002-1446/114%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D9%86%D8%A7%D8%B3%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%201446.mp3'
  ] as const,
};

/** The words of one ayah, in recitation order, in ms from the surah's start. */
function wordsOfAyah(flat: readonly number[]): AyahWordTiming[] {
  const words: AyahWordTiming[] = [];
  for (let index = 1; index + 1 < flat.length; index += 2) {
    words.push({ position: (index - 1) / 2 + 1, startMs: flat[index], endMs: flat[index + 1] });
  }
  return words;
}

/**
 * The word spans of one surah, keyed `سورة:آية` the way the reader asks for
 * them. The big table is loaded the first time a surah of this reciter plays,
 * so a reader on any other reciter never pays for it.
 */
export async function loadBarqiWordTimings(
  surahNumber: number,
): Promise<Map<string, AyahWordTiming[]>> {
  const { BARQI_WORD_TIMINGS_MS } = await import('./barqi-word-timings-data.ts');
  const surah = BARQI_WORD_TIMINGS_MS[surahNumber - 1];
  const timings = new Map<string, AyahWordTiming[]>();
  if (!surah) {
    return timings;
  }
  for (const ayah of surah) {
    const ayahNumber = ayah[0];
    const words = wordsOfAyah(ayah);
    if (words.length > 0) {
      timings.set(`${surahNumber}:${ayahNumber}`, words);
    }
  }
  return timings;
}

/**
 * Where each ayah of one surah starts and ends inside the file: from its first
 * word to its last. Ayat the recording does not carry (١:١ and ١٥:٢٠) are
 * missing, so the reader keeps the previous ayah marked until the next one
 * begins.
 */
export async function loadBarqiAyahSpans(surahNumber: number): Promise<AyahTimeSpan[]> {
  const { BARQI_WORD_TIMINGS_MS } = await import('./barqi-word-timings-data.ts');
  const surah = BARQI_WORD_TIMINGS_MS[surahNumber - 1];
  const spans: AyahTimeSpan[] = [];
  if (!surah) {
    return spans;
  }
  for (const ayah of surah) {
    const words = wordsOfAyah(ayah);
    if (words.length === 0) {
      continue;
    }
    spans.push({
      ayahNumber: ayah[0],
      startMs: words[0].startMs,
      endMs: words[words.length - 1].endMs,
    });
  }
  return spans;
}
