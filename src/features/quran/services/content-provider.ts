import {
  BARQI_RECORDING,
  loadBarqiAyahSpans,
  loadBarqiWordTimings,
} from './barqi-word-timings.ts';
import { HARAM_RECORDING, loadHaramSurah } from './haram-word-timings.ts';
import {
  IBADA_RECORDING,
  loadIbadaAyahSpans,
  loadIbadaWordTimings,
} from './ibada-word-timings.ts';
import { MAHER_MUJAWWAD_VERSE_TIMINGS_MS } from './maher-mujawwad-verse-timings.ts';
import {
  MAHER_RECORDING,
  loadMaherAyahSpans,
  loadMaherWordTimings,
} from './maher-word-timings.ts';
import { SHUBAH_VERSE_TIMINGS_MS } from './shubah-verse-timings.ts';
import type {
  AyahSearchResult,
  MushafPage,
  MushafPageLine,
  QuranAyah,
  QuranSurah,
  QuranSurahDirectory,
  QuranWord,
} from '../types';

export type ContentUnavailableReason = 'network' | 'invalid-data' | 'server';

/** A single Arabic gloss of one Quranic word, keyed by the word as printed. */
export type AyahWordMeaning = {
  word: string;
  meaning: string;
};

/**
 * A whole-surah reciter of the Hafs reading, with timings of its own that ship
 * inside the app, so an ayah starts with no request.
 *
 * Either the files are named `001.mp3` … `114.mp3` under `folder`, or every
 * surah has its own URL in `surahUrls`. The timings are either the ayah spans
 * in `bundledTimings`, or the word spans loaded by `bundledWordTimings`, whose
 * first and last word give the ayah spans.
 */
export type TimedReciter = {
  timingId: number;
  name: string;
  /** The line the reciter list prints under the name. */
  style: string;
  /** The folder holding `001.mp3` … `114.mp3`, when the files are named so. */
  folder: string | null;
  /** One URL per surah, index 0 being سورة الفاتحة, when the names vary. */
  surahUrls: readonly string[] | null;
  /** Ayah spans of this recording, shipped with the app. */
  bundledTimings: readonly (readonly number[])[] | null;
  /** Word spans of this recording, loaded on demand the first time they play. */
  bundledWordTimings: ((surahNumber: number) => Promise<Map<string, AyahWordTiming[]>>) | null;
  /** Ayah spans read off `bundledWordTimings`, in the same shape as `bundledTimings`. */
  wordDerivedAyahSpans: ((surahNumber: number) => Promise<AyahTimeSpan[]>) | null;
};

/**
 * The whole-surah reciters of the Hafs list, two recordings today.
 *
 * «المصحف المجود» by ماهر المعيقلي: all 114 surahs on mp3quran, with the ayah
 * timings of that same recording (mp3quran read 133) shipped inside the app.
 * It was checked on 7 Dec 2026: 6236 ayahs, every surah's last ayah ending
 * inside its own file. The murattal of the same reciter is a separate entry
 * with one file per ayah (see EVERYAYAH_RECITERS), which is why the name here
 * says المجود.
 *
 * «رمضان ١٤٤٦» by محمد زاهر البارقي: the whole mushaf on archive.org, with the
 * word timings of those files shipped inside the app (see
 * `barqi-word-timings.ts`).
 *
 * The murattal of محمد عبادة: the whole mushaf on the app's own bucket, taken
 * from Way2Quran, with the word timings of those files shipped inside the app
 * (see `ibada-word-timings.ts`).
 *
 * The murattal of ماهر المعيقلي: the whole mushaf on the app's own bucket, taken
 * from everyayah, with the word timings of those files shipped inside the app
 * (see `maher-word-timings.ts`). Its own entry, apart from the المجود recording
 * above, which is a different recitation.
 */
export const TIMED_RECITERS: TimedReciter[] = [
  {
    timingId: 133,
    name: 'ماهر المعيقلي (المجود)',
    style: 'حفص عن عاصم · المصحف المجود',
    folder: 'https://cdn.mp3quran.net/audio/maher-muaiqly/r3',
    surahUrls: null,
    bundledTimings: MAHER_MUJAWWAD_VERSE_TIMINGS_MS,
    bundledWordTimings: null,
    wordDerivedAyahSpans: null,
  },
  {
    timingId: BARQI_RECORDING.timingId,
    name: BARQI_RECORDING.name,
    style: BARQI_RECORDING.style,
    folder: null,
    surahUrls: BARQI_RECORDING.surahUrls,
    bundledTimings: null,
    bundledWordTimings: loadBarqiWordTimings,
    wordDerivedAyahSpans: loadBarqiAyahSpans,
  },
  {
    timingId: IBADA_RECORDING.timingId,
    name: IBADA_RECORDING.name,
    style: IBADA_RECORDING.style,
    folder: IBADA_RECORDING.folder,
    surahUrls: null,
    bundledTimings: null,
    bundledWordTimings: loadIbadaWordTimings,
    wordDerivedAyahSpans: loadIbadaAyahSpans,
  },
  {
    timingId: MAHER_RECORDING.timingId,
    name: MAHER_RECORDING.name,
    style: MAHER_RECORDING.style,
    folder: MAHER_RECORDING.folder,
    surahUrls: null,
    bundledTimings: null,
    bundledWordTimings: loadMaherWordTimings,
    wordDerivedAyahSpans: loadMaherAyahSpans,
  },
];

/**
 * Riwayat the reciter list can be shown for. Hafs is the reading the printed
 * Mushaf in the app carries, and keeps the reciter list it has always had;
 * Shubah has a separate list of its own.
 */
export type Rewayah = 'hafs' | 'shubah';

export const REWAYAH_OPTIONS: { value: Rewayah; label: string }[] = [
  { value: 'hafs', label: 'حفص' },
  { value: 'shubah', label: 'شعبة' },
];

export function isRewayah(value: string): value is Rewayah {
  return value === 'hafs' || value === 'shubah';
}

/** Shubah reciter ids get their own offset, clear of the two ranges above. */
const SHUBAH_RECITER_ID_OFFSET = 200000;

/**
 * The prayer recordings of the Haram take an id of their own, clear of the two
 * ranges above. Each ayah of that reciter is its own file with its own window,
 * so it plays like a verse-by-verse reciter rather than a whole-surah one.
 */
const HARAM_RECITER_ID_OFFSET = 300000;

export const HARAM_RECITER_ID = -(HARAM_RECITER_ID_OFFSET + 1);

/**
 * What the reciter list leaves out by default. The Haram prayers are still
 * being finished, so they are only offered when the developer switch in the
 * settings screen asks for them.
 */
export type ReciterListOptions = {
  includeExperimental?: boolean;
};

export function isHaramReciter(reciterId: number): boolean {
  return reciterId === HARAM_RECITER_ID;
}

/**
 * True when the word spans of a reciter come from the aligner, whose word
 * counting differs from the printed page: the reader then marks a word only
 * when both lists have the same length.
 */
export function usesAlignerWordTimings(reciterId: number): boolean {
  return isHaramReciter(reciterId) || getTimedReciter(reciterId)?.bundledWordTimings != null;
}

/**
 * Where the ayah timings of one Shubah recording come from. `'bundled'` means
 * they ship inside the app (`shubah-verse-timings.ts`), measured on the exact
 * files `server` serves, so an ayah starts at once and with no connection.
 * `null` means the recording has no timings and plays from its beginning only.
 */
export type ShubahTimingSource = 'bundled' | null;

export type ShubahReciter = {
  id: number;
  name: string;
  /** Folder holding `001.mp3` … `114.mp3` for the whole Mushaf. */
  server: string;
  /** `null` when the recording carries no ayah timings. */
  timings: ShubahTimingSource;
};

/**
 * The reciters offered for شعبة عن عاصم. One recording qualifies today: صابر
 * عبد الحكم, all 114 surahs, one file per surah on mp3quran, with the ayah
 * timings of that same recording shipped inside the app. It was checked on
 * 7 Dec 2026: 6236 ayahs, every one inside the surah file it belongs to, and
 * all 114 files answering a request.
 *
 * The folder is mp3quran's `saber-abdulhakam/r7`, not way2quran's
 * `shubah-an-asim` the timings were measured on: the two are the same
 * performance (checked sample by sample), but way2quran serves only 44 of the
 * 114 surahs — سورة ٦ و٣١ إلى ٩٩ answer 404 there — so a download of one of
 * those surahs failed with nothing to play. mp3quran carries the full Mushaf.
 *
 * Other whole-surah recordings were left out: with no timings an ayah can
 * neither be started nor followed in them.
 */
export const SHUBAH_RECITERS: readonly ShubahReciter[] = [
  {
    id: -(SHUBAH_RECITER_ID_OFFSET + 1),
    name: 'صابر عبد الحكم',
    server: 'https://cdn.mp3quran.net/audio/saber-abdulhakam/r7',
    timings: 'bundled',
  },
];

/** The line the reciter lists print under a Shubah name. */
export const SHUBAH_STYLE = 'رواية شعبة عن عاصم · سورة كاملة';

/** The Shubah reciter a reader starts on when they switch to that riwaya. */
export const DEFAULT_SHUBAH_RECITER_ID = -(SHUBAH_RECITER_ID_OFFSET + 1);

export function getShubahReciter(reciterId: number): ShubahReciter | undefined {
  return SHUBAH_RECITERS.find((reciter) => reciter.id === reciterId);
}

export function isShubahReciter(reciterId: number): boolean {
  return getShubahReciter(reciterId) !== undefined;
}

/** The Hafs reciter a reader starts on when the settings hold none. */
export const DEFAULT_HAFS_RECITER_ID = 7;

/**
 * The reciter whose voice plays under a riwaya. The two lists never share an
 * id, so an id left in storage from the other riwaya would play the wrong
 * reading; the riwaya decides, and only ever plays one of its own reciters.
 */
export function reciterForRewayah(rewayah: Rewayah, reciterId: number): number {
  if (rewayah === 'shubah') {
    return isShubahReciter(reciterId) ? reciterId : DEFAULT_SHUBAH_RECITER_ID;
  }
  return isShubahReciter(reciterId) ? DEFAULT_HAFS_RECITER_ID : reciterId;
}

/** A whole-surah timed reciter would take the id `-(offset + timing id)`. */
const TIMED_RECITER_ID_OFFSET = 100000;

/**
 * Reciters whose recordings are one file per ayah on everyayah.com, keyed by
 * the id the app stores as a negative reciter id. Every set here was counted
 * against the mushaf: all 6236 ayah files answer a request, and the folder also
 * holds one surah-preview file per surah, which the app never plays.
 */
const EVERYAYAH_RECITERS: Record<number, { name: string; folder: string }> = {
  102: { name: 'ماهر المعيقلي', folder: 'Maher_AlMuaiqly_64kbps' },
  92: { name: 'ياسر الدوسري', folder: 'Yasser_Ad-Dussary_128kbps' },
};

const EVERYAYAH_BASE_URL = 'https://everyayah.com/data/';

function getEveryayahReciter(reciterId: number): { name: string; folder: string } | undefined {
  return reciterId < 0 ? EVERYAYAH_RECITERS[Math.abs(reciterId)] : undefined;
}

export function isFullSurahReciter(reciterId: number): boolean {
  // The Haram prayers are negative ids too, but every ayah is a window inside
  // its own file, so they are played ayah by ayah, not as a whole surah.
  return reciterId < 0 && !isHaramReciter(reciterId) && getEveryayahReciter(reciterId) === undefined;
}

/** True when a whole-surah reciter has ayah timings, so playback can start at any ayah. */
export function hasAyahTimings(reciterId: number): boolean {
  if (!isFullSurahReciter(reciterId)) {
    return false;
  }
  // A Shubah id also sits past the timed offset, so it is answered here first
  // instead of being read as a timed reciter.
  const shubah = getShubahReciter(reciterId);
  if (shubah) {
    return shubah.timings !== null;
  }
  const timed = getTimedReciter(reciterId);
  return timed?.bundledTimings != null || timed?.bundledWordTimings != null;
}

/**
 * True when the reader can mark the word being recited: the verse-by-verse
 * reciters that carry word segments, and the whole-surah recordings whose word
 * spans ship with the app.
 */
export function hasWordTimings(reciterId: number): boolean {
  if (isHaramReciter(reciterId)) {
    return true;
  }
  if (!isFullSurahReciter(reciterId)) {
    return reciterId > 0;
  }
  return getTimedReciter(reciterId)?.bundledWordTimings != null;
}

/** The Hafs whole-surah reciter behind a negative id, if it is one. */
function getTimedReciter(reciterId: number): TimedReciter | undefined {
  if (reciterId >= 0) {
    return undefined;
  }
  return TIMED_RECITERS.find(
    (candidate) => TIMED_RECITER_ID_OFFSET + candidate.timingId === Math.abs(reciterId),
  );
}

export class ContentUnavailableError extends Error {
  readonly reason: ContentUnavailableReason;

  constructor(
    reason: ContentUnavailableReason,
    message: string,
  ) {
    super(message);
    this.name = 'ContentUnavailableError';
    this.reason = reason;
  }
}

/**
 * The reciters the app adds itself on top of whatever the server lists: the
 * everyayah sets, the whole-surah recordings with their own ayah timings, and,
 * only when the developer switch asks for it, the Haram prayers.
 */
export function bundledReciters(options: ReciterListOptions = {}): QuranReciter[] {
  return [
    ...Object.entries(EVERYAYAH_RECITERS).map(([id, reciter]) => ({
      id: -Number(id),
      name: reciter.name,
      style: 'تلاوة بالآية',
    })),
    ...TIMED_RECITERS.map((reciter) => ({
      id: -(TIMED_RECITER_ID_OFFSET + reciter.timingId),
      name: reciter.name,
      style: reciter.style,
    })),
    // The Haram prayers are still being finished, so the list carries them only
    // when the developer switch in the settings asks for them.
    ...(options.includeExperimental === true
      ? [{ id: HARAM_RECITER_ID, name: HARAM_RECORDING.name, style: HARAM_RECORDING.style }]
      : []),
  ];
}

export interface QuranContentProvider {
  getSurahDirectory(): Promise<QuranSurahDirectory>;
  getSurah(surahNumber: number): Promise<QuranSurah>;
  getMushafPage(pageNumber: number): Promise<MushafPage>;
  getPageNumberForSurah(surahNumber: number): Promise<number>;
  getPageNumberForJuz(juzNumber: number): Promise<number>;
  getPageNumberForAyah(surahNumber: number, ayahNumber: number): Promise<number>;
  getAyahAudioUrl(reciterId: number, surahNumber: number, ayahNumber: number): Promise<string>;
  getReciters(riwayah?: Rewayah, options?: ReciterListOptions): Promise<QuranReciter[]>;
  getChapterRecitation(reciterId: number, surahNumber: number): Promise<RecitationTrack[]>;
  getChapterWordTimings(
    reciterId: number,
    surahNumber: number,
  ): Promise<Map<string, AyahWordTiming[]>>;
  getVerseKeysForPage(pageNumber: number): Promise<string[]>;
  getVerseKeysForJuz(juzNumber: number): Promise<string[]>;
  getAyahTafsir(surahNumber: number, ayahNumber: number): Promise<string>;
  getAyahWordMeanings(surahNumber: number, ayahNumber: number): Promise<AyahWordMeaning[]>;
  searchAyahs(query: string, limit?: number): Promise<AyahSearchResult[]>;
}

const API_BASE_URL = 'https://api.quran.com/api/v4';
/**
 * The same source also serves the `/qdc` endpoints. Its paginated
 * `/verses/by_page` window is the printed page itself, while the plain API
 * returns a window shifted by one verse on many pages, which hands the first
 * verse of the page the line numbers of the previous one.
 */
const QDC_API_BASE_URL = 'https://api.qurancdn.com/api/qdc';
const AYAH_AUDIO_BASE_URL = 'https://verses.quran.com/';
const WORD_AUDIO_BASE_URL = 'https://audio.qurancdn.com/';
/**
 * QuranEnc publishes «السراج في بيان غريب القرآن»: an Arabic explanation of the
 * hard words of each ayah, keyed by the word itself. It is the source of the
 * word meanings shown in the reader, which the Quran.com API only serves as a
 * translation in another language.
 */
const WORD_MEANING_BASE_URL = 'https://quranenc.com/api/v1/translation/aya/arabic_seraj';
const SOURCE_ID = 'quran-com-api';
const CONTENT_VERSION = 'api-v4';
const API_REQUEST_TIMEOUT_MS = 15_000;
/**
 * Quran.com resource id for «التفسير الميسر» (Arabic). Verified against
 * GET /resources/tafsirs?language=ar.
 */
const TAFSIR_ID = 16;

export type QuranReciter = {
  id: number;
  name: string;
  style: string;
};

/** A single playable ayah recording resolved from the source reciter. */
export type RecitationTrack = {
  surahNumber: number;
  ayahNumber: number;
  url: string;
  /**
   * Where the ayah sits inside `url`, when the file holds more than that ayah
   * (the Haram prayers): the player jumps to `startMs` and leaves at `endMs`.
   */
  startMs?: number;
  endMs?: number;
};

/**
 * One word of an ayah and the span it occupies inside that ayah's own
 * recording.
 *
 * The source measures its word timings on the continuous surah file, so every
 * span is rebased onto the start of its own ayah here: the reader plays one
 * file per ayah, and these offsets are then read from that file's first sample.
 */
export type AyahWordTiming = {
  /** 1-based position of the word inside its ayah, matching the printed page. */
  position: number;
  startMs: number;
  endMs: number;
};

const VERSE_KEY_PAGE_SIZE = 300;

/** Where one ayah sits inside a whole-surah recording. */
export type AyahTimeSpan = {
  ayahNumber: number;
  startMs: number;
  endMs: number;
};

/** The bundled ayah spans of one surah of a whole-surah recording. */
function bundledAyahTimings(
  timings: readonly (readonly number[])[] | null,
  surahNumber: number,
): AyahTimeSpan[] | null {
  const flat = timings?.[surahNumber - 1];
  if (!flat) {
    return null;
  }
  const spans: AyahTimeSpan[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    spans.push({ ayahNumber: index / 2 + 1, startMs: flat[index], endMs: flat[index + 1] });
  }
  return spans;
}

export class QuranComContentProvider implements QuranContentProvider {
  private surahDirectoryPromise: Promise<QuranSurahDirectory> | null = null;
  private basmalaWordsPromise: Promise<{ codeV2: string; textUthmani: string }[]> | null = null;

  async getSurahDirectory(): Promise<QuranSurahDirectory> {
    if (!this.surahDirectoryPromise) {
      this.surahDirectoryPromise = this.fetchSurahDirectory().catch((error: unknown) => {
        this.surahDirectoryPromise = null;
        throw error;
      });
    }
    return this.surahDirectoryPromise;
  }

  private async fetchSurahDirectory(): Promise<QuranSurahDirectory> {
    const payload = await this.requestJson('/chapters?language=ar');
    if (!isRecord(payload) || !Array.isArray(payload.chapters) || payload.chapters.length !== 114) {
      throw new ContentUnavailableError('invalid-data', 'Surah directory has an invalid shape.');
    }

    const seen = new Set<number>();
    const surahs = payload.chapters.map((item: unknown) => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'number' ||
        !Number.isInteger(item.id) ||
        item.id < 1 ||
        item.id > 114 ||
        typeof item.name_arabic !== 'string' ||
        item.name_arabic.trim().length === 0 ||
        typeof item.verses_count !== 'number' ||
        !Number.isInteger(item.verses_count) ||
        item.verses_count < 1 ||
        item.revelation_place !== 'makkah' && item.revelation_place !== 'madinah' ||
        seen.has(item.id)
      ) {
        throw new ContentUnavailableError(
          'invalid-data',
          'Surah directory contains an invalid or duplicate entry.',
        );
      }

      seen.add(item.id);
      const revelationPlace: QuranSurahDirectory['surahs'][number]['revelationPlace'] =
        item.revelation_place;
      return {
        surahNumber: item.id,
        nameArabic: item.name_arabic,
        ayahCount: item.verses_count,
        revelationPlace,
      };
    });

    if (seen.size !== 114) {
      throw new ContentUnavailableError('invalid-data', 'Surah directory is incomplete.');
    }

    return {
      sourceId: SOURCE_ID,
      contentVersion: CONTENT_VERSION,
      surahs: surahs.sort((a, b) => a.surahNumber - b.surahNumber),
    };
  }

  async getSurah(surahNumber: number): Promise<QuranSurah> {
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new RangeError('Surah number must be between 1 and 114.');
    }

    const [chapterPayload, versesPayload] = await Promise.all([
      this.requestJson(`/chapters/${surahNumber}?language=ar`),
      this.requestJson(
        `/verses/by_chapter/${surahNumber}?language=ar&words=true&word_fields=text_uthmani%2Ctranslation&fields=text_uthmani_tajweed&per_page=300`,
      ),
    ]);

    return parseSurah(chapterPayload, versesPayload, surahNumber);
  }

  async getMushafPage(pageNumber: number): Promise<MushafPage> {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) {
      throw new RangeError('Mushaf page number must be between 1 and 604.');
    }

    const [directory, versesPayload] = await Promise.all([
      this.getSurahDirectory(),
      this.requestJson(
        `/verses/by_page/${pageNumber}?language=ar&mushaf=19&words=true&word_fields=code_v2%2Ctext_uthmani%2Caudio_url%2Ctranslation&fields=text_uthmani_tajweed&per_page=300`,
        QDC_API_BASE_URL,
      ),
    ]);

    const page = parseMushafPage(versesPayload, pageNumber, directory);
    const hasBasmalaOpening = page.ayahs.some(
      (ayah) => ayah.ayahNumber === 1 && ayah.surahNumber !== 1 && ayah.surahNumber !== 9,
    );
    if (!hasBasmalaOpening) {
      return page;
    }
    return { ...page, basmalaWords: await this.getBasmalaWords() };
  }

  private async getBasmalaWords(): Promise<{ codeV2: string; textUthmani: string }[]> {
    if (!this.basmalaWordsPromise) {
      this.basmalaWordsPromise = this.getMushafPage(1)
        .then((page) => page.lines
          .flatMap((line) => line.words)
          .filter((word) =>
            word.surahNumber === 1 &&
            word.ayahNumber === 1 &&
            word.charType === 'word',
          )
          .map(({ codeV2, textUthmani }) => ({ codeV2, textUthmani })))
        .then((words) => {
          if (words.length === 0) {
            throw new ContentUnavailableError(
              'invalid-data',
              'The source Mushaf page does not contain Basmala glyphs.',
            );
          }
          return words;
        })
        .catch((error: unknown) => {
          this.basmalaWordsPromise = null;
          throw error;
        });
    }
    return this.basmalaWordsPromise;
  }

  async getPageNumberForSurah(surahNumber: number): Promise<number> {
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new RangeError('Surah number must be between 1 and 114.');
    }
    return this.getFirstPageNumber(`/verses/by_chapter/${surahNumber}?fields=page_number&per_page=1`, `${surahNumber}:1`);
  }

  async getPageNumberForJuz(juzNumber: number): Promise<number> {
    if (!Number.isInteger(juzNumber) || juzNumber < 1 || juzNumber > 30) {
      throw new RangeError('Juz number must be between 1 and 30.');
    }
    return this.getFirstPageNumber(`/verses/by_juz/${juzNumber}?fields=page_number&per_page=1`, null);
  }

  private async getFirstPageNumber(path: string, expectedVerseKey: string | null): Promise<number> {
    const payload = await this.requestJson(path);
    if (
      !isRecord(payload) ||
      !Array.isArray(payload.verses) ||
      payload.verses.length !== 1 ||
      !isRecord(payload.verses[0]) ||
      typeof payload.verses[0].page_number !== 'number' ||
      !Number.isInteger(payload.verses[0].page_number) ||
      payload.verses[0].page_number < 1 ||
      payload.verses[0].page_number > 604 ||
      expectedVerseKey !== null && payload.verses[0].verse_key !== expectedVerseKey
    ) {
      throw new ContentUnavailableError('invalid-data', 'The requested Mushaf location is invalid.');
    }
    return payload.verses[0].page_number;
  }

  async getPageNumberForAyah(surahNumber: number, ayahNumber: number): Promise<number> {
    assertAyahReference(surahNumber, ayahNumber);
    const payload = await this.requestJson(
      `/verses/by_key/${surahNumber}:${ayahNumber}?fields=page_number`,
    );
    if (
      !isRecord(payload) ||
      !isRecord(payload.verse) ||
      typeof payload.verse.page_number !== 'number' ||
      !Number.isInteger(payload.verse.page_number) ||
      payload.verse.page_number < 1 ||
      payload.verse.page_number > 604
    ) {
      throw new ContentUnavailableError('invalid-data', 'The requested Mushaf location is invalid.');
    }
    return payload.verse.page_number;
  }

  async getAyahTafsir(surahNumber: number, ayahNumber: number): Promise<string> {
    assertAyahReference(surahNumber, ayahNumber);
    const payload = await this.requestJson(
      `/tafsirs/${TAFSIR_ID}/by_ayah/${surahNumber}:${ayahNumber}`,
    );
    if (!isRecord(payload) || !isRecord(payload.tafsir) || typeof payload.tafsir.text !== 'string') {
      throw new ContentUnavailableError('invalid-data', 'Tafsir response is invalid.');
    }
    const text = stripMarkup(payload.tafsir.text);
    if (text.length === 0) {
      throw new ContentUnavailableError('invalid-data', 'Tafsir response is empty.');
    }
    return text;
  }

  async getAyahWordMeanings(surahNumber: number, ayahNumber: number): Promise<AyahWordMeaning[]> {
    assertAyahReference(surahNumber, ayahNumber);
    const payload = await this.requestJson(
      `/${surahNumber}/${ayahNumber}`,
      WORD_MEANING_BASE_URL,
    );
    if (
      !isRecord(payload) ||
      !isRecord(payload.result) ||
      typeof payload.result.translation !== 'string'
    ) {
      throw new ContentUnavailableError('invalid-data', 'Word meaning response is invalid.');
    }
    // An ayah whose words are all clear has no entries; that is not an error.
    return parseWordMeanings(payload.result.translation);
  }

  async searchAyahs(query: string, limit = 20): Promise<AyahSearchResult[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      throw new RangeError('بحث فارغ.');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new RangeError('Search limit must be an integer between 1 and 50.');
    }
    const searchQuery = getArabicSearchWords(trimmed).join(' ') || trimmed;
    // `language=ar` makes this endpoint answer 204 with an empty body, which
    // reaches the client as unparsable JSON. The default language serves the
    // Arabic source text just as well.
    const payload = await this.requestJson(
      `/search?q=${encodeURIComponent(searchQuery)}&size=${limit}&page=1`,
    );

    if (!isRecord(payload) || !isRecord(payload.search) || !Array.isArray(payload.search.results)) {
      throw new ContentUnavailableError('invalid-data', 'Search response is invalid.');
    }

    const searchItems = payload.search.results.filter(
      (item: unknown): item is Record<string, unknown> =>
        isRecord(item) && typeof item.verse_key === 'string',
    );

    // The source search is approximate; only keep candidates whose canonical
    // Arabic text contains the exact word or phrase the user entered.
    const results = await Promise.all(
      searchItems.map(async (item) => {
        const verseKey = item.verse_key as string;
        const match = /^(\d{1,3}):(\d{1,3})$/.exec(verseKey);
        if (!match) {
          return null;
        }

        const surahNumber = Number(match[1]);
        const ayahNumber = Number(match[2]);
        let text: string | null = null;

        try {
          const versePayload = await this.requestJson(
            `/verses/by_key/${verseKey}?language=ar&fields=text_uthmani`,
            QDC_API_BASE_URL,
          );

          if (
            isRecord(versePayload) &&
            isRecord(versePayload.verse) &&
            typeof versePayload.verse.text_uthmani === 'string'
          ) {
            text = stripMarkup(versePayload.verse.text_uthmani);
          }
        } catch {
          // Use the search snippet only when it independently matches below.
        }

        if (text === null && typeof item.text === 'string') {
          text = stripMarkup(item.text);
        }
        if (text === null || !matchesExactArabicSearch(trimmed, text)) {
          return null;
        }

        return { surahNumber, ayahNumber, text };
      }),
    );

    return results
      .filter((result): result is AyahSearchResult => result !== null)
      .sort((a, b) => a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber);
  }

  async getAyahAudioUrl(
    reciterId: number,
    surahNumber: number,
    ayahNumber: number,
  ): Promise<string> {
    if (
      !Number.isInteger(reciterId) ||
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114 ||
      !Number.isInteger(ayahNumber) ||
      ayahNumber < 1
    ) {
      throw new RangeError('Reciter, surah, and ayah must be valid positive integers.');
    }
    const everyayah = getEveryayahReciter(reciterId);
    if (everyayah) {
      return this.getEveryayahAyahAudioUrl(everyayah.folder, surahNumber, ayahNumber);
    }
    if (isFullSurahReciter(reciterId)) {
      const tracks = await this.getChapterRecitation(reciterId, surahNumber);
      const track = tracks.find((candidate) => candidate.ayahNumber === 0);
      if (!track) {
        throw new ContentUnavailableError('invalid-data', 'لا يتوفر تسجيل للسورة المطلوبة.');
      }
      return track.url;
    }

    const payload = await this.requestJson(
      `/recitations/${reciterId}/by_ayah/${surahNumber}:${ayahNumber}`,
    );
    if (
      !isRecord(payload) ||
      !Array.isArray(payload.audio_files) ||
      payload.audio_files.length !== 1 ||
      !isRecord(payload.audio_files[0]) ||
      payload.audio_files[0].verse_key !== `${surahNumber}:${ayahNumber}` ||
      typeof payload.audio_files[0].url !== 'string' ||
      !isSafeAudioPath(payload.audio_files[0].url)
    ) {
      throw new ContentUnavailableError('invalid-data', 'Ayah audio response is invalid.');
    }

    return new URL(payload.audio_files[0].url, AYAH_AUDIO_BASE_URL).toString();
  }

  async getReciters(
    riwayah: Rewayah = 'hafs',
    options: ReciterListOptions = {},
  ): Promise<QuranReciter[]> {
    // The Shubah list needs no request: the recording and the ayah timings of
    // its files both ship with the app.
    if (riwayah === 'shubah') {
      return SHUBAH_RECITERS.map((reciter) => ({
        id: reciter.id,
        name: reciter.name,
        style: SHUBAH_STYLE,
      }));
    }
    const payload = await this.requestJson('/resources/chapter_reciters?language=ar');
    if (!isRecord(payload) || !Array.isArray(payload.reciters) || payload.reciters.length === 0) {
      throw new ContentUnavailableError('invalid-data', 'Reciter list has an invalid shape.');
    }

    const seen = new Set<number>();
    const reciters = payload.reciters.map((item: unknown) => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'number' ||
        !Number.isInteger(item.id) ||
        item.id < 1 ||
        seen.has(item.id) ||
        typeof item.name !== 'string' ||
        item.name.trim().length === 0 ||
        !isRecord(item.style) ||
        typeof item.style.name !== 'string'
      ) {
        throw new ContentUnavailableError('invalid-data', 'Reciter list contains an invalid entry.');
      }

      seen.add(item.id);

      return {
        id: item.id,
        name: item.name,
        style: item.style.name,
      };
    });

    const playableReciters: QuranReciter[] = [];
    for (const reciter of reciters) {
      try {
        await this.getAyahAudioUrl(reciter.id, 1, 1);
        playableReciters.push(reciter);
      } catch (error) {
        if (
          error instanceof ContentUnavailableError &&
          error.reason === 'server' &&
          error.message === 'Quran.com API returned HTTP 404.'
        ) {
          continue;
        }
        throw error;
      }
    }

    if (playableReciters.length === 0) {
      throw new ContentUnavailableError(
        'invalid-data',
        'Quran.com did not provide a playable reciter.',
      );
    }
    // The quran.com reciters that answer an ayah request, the everyayah sets
    // above, and the whole-surah recordings that carry their own ayah timings
    // (those start at any ayah, so they belong here too).
    return [...playableReciters, ...bundledReciters(options)];
  }

  async getChapterRecitation(reciterId: number, surahNumber: number): Promise<RecitationTrack[]> {
    if (isHaramReciter(reciterId)) {
      if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
        throw new ContentUnavailableError('invalid-data', 'لا تتوفر هذه السورة للقارئ المختار.');
      }
      // Each ayah is its own short clip, so it plays like any other ayah
      // recording: no window inside a longer file.
      const slices = await loadHaramSurah(surahNumber);
      return slices.map((slice) => ({
        surahNumber,
        ayahNumber: slice.ayahNumber,
        url: slice.url,
      }));
    }
    const shubah = getShubahReciter(reciterId);
    if (shubah) {
      if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
        throw new RangeError('Surah number must be between 1 and 114.');
      }
      return [{
        surahNumber,
        ayahNumber: 0,
        url: `${shubah.server}/${String(surahNumber).padStart(3, '0')}.mp3`,
      }];
    }
    const everyayahChapter = getEveryayahReciter(reciterId);
    if (everyayahChapter) {
      const surah = await this.getSurahDirectory().then((directory) =>
        directory.surahs.find((candidate) => candidate.surahNumber === surahNumber),
      );
      if (!surah) {
        throw new ContentUnavailableError('invalid-data', 'لا تتوفر السورة المطلوبة.');
      }
      return Array.from({ length: surah.ayahCount }, (_, index) => {
        const ayahNumber = index + 1;
        return {
          surahNumber,
          ayahNumber,
          url: this.getEveryayahAyahAudioUrl(everyayahChapter.folder, surahNumber, ayahNumber),
        };
      });
    }
    const timed = getTimedReciter(reciterId);
    if (isFullSurahReciter(reciterId) && timed) {
      if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
        throw new ContentUnavailableError('invalid-data', 'لا تتوفر هذه السورة للقارئ المختار.');
      }
      const url = timed.surahUrls
        ? timed.surahUrls[surahNumber - 1]
        : `${timed.folder}/${String(surahNumber).padStart(3, '0')}.mp3`;
      if (!url) {
        throw new ContentUnavailableError('invalid-data', 'لا تتوفر هذه السورة للقارئ المختار.');
      }
      return [{ surahNumber, ayahNumber: 0, url }];
    }
    if (isFullSurahReciter(reciterId)) {
      // No whole-surah reciter outside Shubah is offered any more, so an id
      // left in an older install has nothing to play.
      throw new ContentUnavailableError('invalid-data', 'لا يتوفر هذا القارئ.');
    }
    if (!Number.isInteger(reciterId) || reciterId < 1) {
      throw new RangeError('Reciter id must be a positive integer.');
    }
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new RangeError('Surah number must be between 1 and 114.');
    }

    const payload = await this.requestJson(
      `/recitations/${reciterId}/by_chapter/${surahNumber}?per_page=${VERSE_KEY_PAGE_SIZE}`,
    );
    if (!isRecord(payload) || !Array.isArray(payload.audio_files)) {
      throw new ContentUnavailableError('invalid-data', 'Chapter recitation response is invalid.');
    }

    const seen = new Set<number>();
    const tracks: RecitationTrack[] = [];
    for (const item of payload.audio_files) {
      if (
        !isRecord(item) ||
        typeof item.verse_key !== 'string' ||
        typeof item.url !== 'string' ||
        !isSafeAudioPath(item.url)
      ) {
        throw new ContentUnavailableError(
          'invalid-data',
          'Chapter recitation contains an invalid entry.',
        );
      }
      const match = /^(\d{1,3}):(\d{1,3})$/.exec(item.verse_key);
      if (!match || Number(match[1]) !== surahNumber || seen.has(Number(match[2]))) {
        throw new ContentUnavailableError(
          'invalid-data',
          'Chapter recitation references an invalid verse.',
        );
      }
      seen.add(Number(match[2]));
      tracks.push({
        surahNumber,
        ayahNumber: Number(match[2]),
        url: new URL(item.url, AYAH_AUDIO_BASE_URL).toString(),
      });
    }

    if (tracks.length === 0) {
      throw new ContentUnavailableError('invalid-data', 'Chapter recitation is empty.');
    }
    return tracks.sort((left, right) => left.ayahNumber - right.ayahNumber);
  }

  /**
   * Word spans for every ayah of one surah, keyed by `surah:ayah`.
   *
   * The source only publishes word timings alongside the continuous surah
   * recording, and it measures them from that file's first sample, so each span
   * is rebased onto the start of its own ayah. Some ayahs mix complete
   * `[position, start, end]` spans with bare `[position]` placeholders that
   * carry no timing; only the complete spans are kept, so an ayah whose words
   * are all placeholders simply has no entry and falls back to nothing.
   */
  async getChapterWordTimings(
    reciterId: number,
    surahNumber: number,
  ): Promise<Map<string, AyahWordTiming[]>> {
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new RangeError('Surah number must be between 1 and 114.');
    }
    // A whole-surah recording whose word spans ship with the app answers with
    // no request. Its spans are read from the start of the surah file, which is
    // what the player reports while it plays that file.
    const bundled = getTimedReciter(reciterId)?.bundledWordTimings;
    if (bundled) {
      return bundled(surahNumber);
    }
    // The Haram prayers: the words of each ayah, read inside its own recording.
    if (isHaramReciter(reciterId)) {
      const timings = new Map<string, AyahWordTiming[]>();
      for (const slice of await loadHaramSurah(surahNumber)) {
        if (slice.words.length > 0) {
          timings.set(`${surahNumber}:${slice.ayahNumber}`, slice.words);
        }
      }
      return timings;
    }
    if (!Number.isInteger(reciterId) || reciterId < 1) {
      throw new RangeError('Reciter id must be a positive integer.');
    }

    const payload = await this.requestJson(
      `/audio/reciters/${reciterId}/audio_files?chapter=${surahNumber}&segments=true`,
      QDC_API_BASE_URL,
    );
    if (!isRecord(payload) || !Array.isArray(payload.audio_files)) {
      throw new ContentUnavailableError('invalid-data', 'Word timing response is invalid.');
    }

    const timings = new Map<string, AyahWordTiming[]>();
    for (const file of payload.audio_files) {
      if (!isRecord(file) || !Array.isArray(file.verse_timings)) {
        continue;
      }
      for (const verse of file.verse_timings) {
        if (
          !isRecord(verse) ||
          typeof verse.verse_key !== 'string' ||
          typeof verse.timestamp_from !== 'number' ||
          !Number.isFinite(verse.timestamp_from) ||
          typeof verse.timestamp_to !== 'number' ||
          !Number.isFinite(verse.timestamp_to) ||
          verse.timestamp_to <= verse.timestamp_from ||
          !Array.isArray(verse.segments)
        ) {
          continue;
        }
        const match = /^(\d{1,3}):(\d{1,3})$/.exec(verse.verse_key);
        if (!match || Number(match[1]) !== surahNumber) {
          continue;
        }

        const origin = verse.timestamp_from;
        const ayahDuration = verse.timestamp_to - origin;
        const words: AyahWordTiming[] = [];
        for (const segment of verse.segments) {
          if (
            !Array.isArray(segment) ||
            segment.length !== 3 ||
            typeof segment[0] !== 'number' ||
            !Number.isInteger(segment[0]) ||
            segment[0] < 1 ||
            typeof segment[1] !== 'number' ||
            !Number.isFinite(segment[1]) ||
            typeof segment[2] !== 'number' ||
            !Number.isFinite(segment[2])
          ) {
            continue;
          }
          const startMs = Math.max(0, Math.round(segment[1] - origin));
          const endMs = Math.min(ayahDuration, Math.round(segment[2] - origin));
          if (endMs > startMs) {
            words.push({ position: segment[0], startMs, endMs });
          }
        }
        if (words.length > 0) {
          timings.set(verse.verse_key, words);
        }
      }
    }
    return timings;
  }

  /**
   * Start and end of every ayah inside a whole-surah recording, or null when
   * the reciter has no timing data. The basmala before the first ayah is not an
   * ayah and is left out.
   */
  async getFullSurahAyahTimings(
    reciterId: number,
    surahNumber: number,
  ): Promise<AyahTimeSpan[] | null> {
    if (!isFullSurahReciter(reciterId)) {
      return null;
    }
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new RangeError('Surah number must be between 1 and 114.');
    }
    const shubah = getShubahReciter(reciterId);
    if (shubah) {
      // The timings ship with the app, so the ayah is known with no request.
      return shubah.timings === 'bundled'
        ? bundledAyahTimings(SHUBAH_VERSE_TIMINGS_MS, surahNumber)
        : null;
    }
    const timed = getTimedReciter(reciterId);
    if (!timed) {
      return null;
    }
    if (timed.bundledTimings) {
      return bundledAyahTimings(timed.bundledTimings, surahNumber);
    }
    // A recording whose timings were measured word by word: the ayah runs from
    // its first word to its last.
    if (timed.wordDerivedAyahSpans) {
      const spans = await timed.wordDerivedAyahSpans(surahNumber);
      return spans.length > 0 ? spans : null;
    }
    return null;
  }
  private getEveryayahAyahAudioUrl(
    folder: string,
    surahNumber: number,
    ayahNumber: number,
  ): string {
    return `${EVERYAYAH_BASE_URL}${folder}/${String(surahNumber).padStart(3, '0')}${String(ayahNumber).padStart(3, '0')}.mp3`;
  }

  async getVerseKeysForPage(pageNumber: number): Promise<string[]> {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) {
      throw new RangeError('Mushaf page number must be between 1 and 604.');
    }
    return this.collectVerseKeys(
      `/verses/by_page/${pageNumber}?language=ar&mushaf=19&fields=verse_key`,
      QDC_API_BASE_URL,
    );
  }

  async getVerseKeysForJuz(juzNumber: number): Promise<string[]> {
    if (!Number.isInteger(juzNumber) || juzNumber < 1 || juzNumber > 30) {
      throw new RangeError('Juz number must be between 1 and 30.');
    }
    return this.collectVerseKeys(`/verses/by_juz/${juzNumber}?language=ar&fields=verse_key`);
  }

  private async collectVerseKeys(
    path: string,
    baseUrl: string = API_BASE_URL,
  ): Promise<string[]> {
    const verseKeys: string[] = [];
    let totalRecords: number | null = null;
    let pageNumber = 1;
    for (;;) {
      const payload = await this.requestJson(
        `${path}&per_page=${VERSE_KEY_PAGE_SIZE}&page=${pageNumber}`,
        baseUrl,
      );
      if (
        !isRecord(payload) ||
        !Array.isArray(payload.verses) ||
        !isRecord(payload.pagination) ||
        typeof payload.pagination.total_records !== 'number' ||
        !Number.isInteger(payload.pagination.total_records) ||
        payload.pagination.total_records < 1
      ) {
        throw new ContentUnavailableError('invalid-data', 'Verse key response is invalid.');
      }
      totalRecords = payload.pagination.total_records;

      for (const verse of payload.verses) {
        if (
          !isRecord(verse) ||
          typeof verse.verse_key !== 'string' ||
          !/^\d{1,3}:\d{1,3}$/.test(verse.verse_key)
        ) {
          throw new ContentUnavailableError(
            'invalid-data',
            'Verse key response contains an invalid entry.',
          );
        }
        verseKeys.push(verse.verse_key);
      }

      if (verseKeys.length >= totalRecords || payload.verses.length === 0) {
        break;
      }
      pageNumber += 1;
    }

    if (totalRecords === null || verseKeys.length < totalRecords) {
      throw new ContentUnavailableError('invalid-data', 'Verse key response is incomplete.');
    }
    return verseKeys;
  }

  getWordAudioUrl(audioPath: string): string {
    if (!isSafeWordAudioPath(audioPath)) {
      throw new ContentUnavailableError('invalid-data', 'Word audio path is invalid.');
    }
    return new URL(audioPath, WORD_AUDIO_BASE_URL).toString();
  }

  /**
   * Recording of a single word, addressed by its position inside the ayah.
   *
   * The word recordings are numbered by that position, but the `audio_url` the
   * API attaches to a word counts every pause mark as a word too: from the
   * first pause mark on it points one file ahead, so it plays the following
   * word. The position this page already carries is the numbering that exists
   * on the CDN, so the URL is rebuilt from it instead of trusted as-is.
   */
  getWordAudioUrlForPosition(
    surahNumber: number,
    ayahNumber: number,
    position: number,
  ): string {
    if (
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114 ||
      !Number.isInteger(ayahNumber) ||
      ayahNumber < 1 ||
      !Number.isInteger(position) ||
      position < 1 ||
      position > 999
    ) {
      throw new ContentUnavailableError('invalid-data', 'Word audio reference is invalid.');
    }
    return this.getWordAudioUrl(
      `wbw/${padToThree(surahNumber)}_${padToThree(ayahNumber)}_${padToThree(position)}.mp3`,
    );
  }

  private async requestJson(path: string, baseUrl: string = API_BASE_URL): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ContentUnavailableError(
          'server',
          `Quran.com API returned HTTP ${response.status}.`,
        );
      }
      // 204 is "ok" but carries no body, so `json()` would fail with a
      // misleading parse error instead of telling us the source had nothing.
      if (response.status === 204) {
        throw new ContentUnavailableError('invalid-data', 'المصدر لم يُرجع أي بيانات.');
      }
      return await response.json();
    } catch (error) {
      if (error instanceof ContentUnavailableError) {
        throw error;
      }
      if (controller.signal.aborted) {
        throw new ContentUnavailableError('network', 'انتهت مهلة الاتصال بمصدر القرآن.');
      }
      if (error instanceof SyntaxError) {
        throw new ContentUnavailableError('invalid-data', 'Quran.com API returned invalid JSON.');
      }
      throw new ContentUnavailableError(
        'network',
        error instanceof Error ? error.message : 'Quran.com could not be reached.',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

function parseMushafPage(
  versesPayload: unknown,
  pageNumber: number,
  directory: QuranSurahDirectory,
): MushafPage {
  if (
    !isRecord(versesPayload) ||
    !Array.isArray(versesPayload.verses) ||
    !isRecord(versesPayload.pagination) ||
    versesPayload.pagination.total_records !== versesPayload.verses.length ||
    versesPayload.verses.length === 0
  ) {
    throw new ContentUnavailableError('invalid-data', 'Mushaf page response is invalid.');
  }

  const lines = new Map<number, MushafPageLine['words']>();
  const seenWordIds = new Set<number>();
  const surahByNumber = new Map(directory.surahs.map((surah) => [surah.surahNumber, surah]));
  const surahs = new Map<number, QuranSurahDirectory['surahs'][number]>();
  const ayahs: MushafPage['ayahs'] = [];
  let juzNumber: number | null = null;
  let hizbNumber: number | null = null;
  let previousSurahNumber = 0;
  let previousAyahNumber = 0;
  for (const verse of versesPayload.verses) {
    if (
      !isRecord(verse) ||
      typeof verse.verse_key !== 'string' ||
      !/^\d{1,3}:\d{1,3}$/.test(verse.verse_key) ||
      typeof verse.verse_number !== 'number' ||
      !Number.isInteger(verse.verse_number) ||
      typeof verse.page_number !== 'number' ||
      verse.page_number !== pageNumber ||
      typeof verse.juz_number !== 'number' ||
      !Number.isInteger(verse.juz_number) ||
      verse.juz_number < 1 ||
      verse.juz_number > 30 ||
      typeof verse.hizb_number !== 'number' ||
      !Number.isInteger(verse.hizb_number) ||
      verse.hizb_number < 1 ||
      verse.hizb_number > 60 ||
      !Array.isArray(verse.words)
    ) {
      throw new ContentUnavailableError('invalid-data', 'Mushaf page contains an invalid verse.');
    }

    const [rawSurahNumber] = verse.verse_key.split(':');
    const surahNumber = Number(rawSurahNumber);
    const surah = surahByNumber.get(surahNumber);
    if (
      !surah ||
      verse.verse_number < 1 ||
      verse.verse_number > surah.ayahCount ||
      verse.verse_key !== `${surahNumber}:${verse.verse_number}` ||
      !Array.isArray(verse.words)
    ) {
      throw new ContentUnavailableError('invalid-data', 'Mushaf page references an unknown verse.');
    }
    if (
      previousSurahNumber > 0 &&
      !(
        surahNumber === previousSurahNumber &&
        verse.verse_number === previousAyahNumber + 1
      ) &&
      !(surahNumber === previousSurahNumber + 1 && verse.verse_number === 1)
    ) {
      throw new ContentUnavailableError('invalid-data', 'Mushaf page verses are out of sequence.');
    }

    let previousPosition = 0;
    const ayahWords: QuranAyah['words'] = [];
    for (const item of verse.words) {
      if (
        !isRecord(item) ||
        item.char_type_name !== 'word' && item.char_type_name !== 'end' ||
        typeof item.id !== 'number' ||
        !Number.isInteger(item.id) ||
        item.id < 1 ||
        seenWordIds.has(item.id) ||
        typeof item.position !== 'number' ||
        !Number.isInteger(item.position) ||
        item.position <= previousPosition ||
        item.page_number !== pageNumber ||
        typeof item.line_number !== 'number' ||
        !Number.isInteger(item.line_number) ||
        item.line_number < 1 ||
        item.line_number > 16 ||
        typeof item.code_v2 !== 'string' ||
        item.code_v2.length === 0 ||
        typeof item.text_uthmani !== 'string' ||
        item.text_uthmani.length === 0 ||
        !isSourceWordAudio(item.audio_url)
      ) {
        throw new ContentUnavailableError('invalid-data', 'Mushaf page contains an invalid word.');
      }

      previousPosition = item.position;
      seenWordIds.add(item.id);
      const wordId = String(item.id);
      const audioUrl = toWordAudioReference(item.audio_url);
      const lineWords = lines.get(item.line_number) ?? [];
      lineWords.push({
        id: wordId,
        surahNumber,
        ayahNumber: verse.verse_number,
        position: item.position,
        pageNumber,
        lineNumber: item.line_number,
        charType: item.char_type_name,
        codeV2: item.code_v2,
        textUthmani: item.text_uthmani,
        audioUrl,
      });
      lines.set(item.line_number, lineWords);
      if (item.char_type_name === 'word') {
        ayahWords.push({
          id: wordId,
          position: item.position,
          textUthmani: item.text_uthmani,
          audioUrl,
          translationText: parseWordTranslation(item.translation),
        });
      }
    }

    if (
      ayahWords.length === 0 ||
      typeof verse.text_uthmani_tajweed !== 'string' ||
      verse.text_uthmani_tajweed.trim().length === 0
    ) {
      throw new ContentUnavailableError('invalid-data', 'Mushaf page has incomplete Tajweed text.');
    }

    if (!surahs.has(surahNumber)) {
      surahs.set(surahNumber, surah);
    }
    juzNumber ??= verse.juz_number;
    hizbNumber ??= verse.hizb_number;
    previousSurahNumber = surahNumber;
    previousAyahNumber = verse.verse_number;
    ayahs.push({
      surahNumber,
      ayahNumber: verse.verse_number,
      words: ayahWords,
      tajweedText: verse.text_uthmani_tajweed,
    });
  }

  const pageLines: MushafPageLine[] = [...lines.entries()]
    .sort(([left], [right]) => left - right)
    .map(([lineNumber, words]) => ({ lineNumber, words }));

  if (pageLines.length === 0 || juzNumber === null || hizbNumber === null) {
    throw new ContentUnavailableError('invalid-data', 'Mushaf page is missing source metadata.');
  }

  return {
    pageNumber,
    mushafId: 19,
    juzNumber,
    hizbNumber,
    basmalaWords: null,
    surahs: [...surahs.values()],
    ayahs,
    lines: pageLines,
  };
}

function parseSurah(
  chapterPayload: unknown,
  versesPayload: unknown,
  requestedSurah: number,
): QuranSurah {
  if (
    !isRecord(chapterPayload) ||
    !isRecord(chapterPayload.chapter) ||
    chapterPayload.chapter.id !== requestedSurah ||
    typeof chapterPayload.chapter.name_arabic !== 'string' ||
    chapterPayload.chapter.name_arabic.trim().length === 0 ||
    chapterPayload.chapter.revelation_place !== 'makkah' &&
      chapterPayload.chapter.revelation_place !== 'madinah' ||
    typeof chapterPayload.chapter.verses_count !== 'number' ||
    !Number.isInteger(chapterPayload.chapter.verses_count) ||
    chapterPayload.chapter.verses_count < 1 ||
    !isRecord(versesPayload) ||
    !Array.isArray(versesPayload.verses) ||
    !isRecord(versesPayload.pagination) ||
    versesPayload.pagination.total_records !== chapterPayload.chapter.verses_count ||
    versesPayload.verses.length !== chapterPayload.chapter.verses_count
  ) {
    throw new ContentUnavailableError(
      'invalid-data',
      'Surah response is incomplete or has an invalid shape.',
    );
  }

  const seenWordIds = new Set<number>();
  let expectedAyahNumber = 1;
  const ayahs: QuranSurah['ayahs'] = versesPayload.verses.map((verse: unknown) => {
    if (
      !isRecord(verse) ||
      typeof verse.verse_number !== 'number' ||
      !Number.isInteger(verse.verse_number) ||
      verse.verse_number !== expectedAyahNumber ||
      !Array.isArray(verse.words)
    ) {
      throw new ContentUnavailableError('invalid-data', 'An ayah has an invalid response shape.');
    }
    expectedAyahNumber += 1;

    let expectedWordPosition = 1;
    const words = verse.words
      .filter((word: unknown) => isRecord(word) && word.char_type_name === 'word')
      .map((word: unknown) => {
        if (
          !isRecord(word) ||
          typeof word.id !== 'number' ||
          !Number.isInteger(word.id) ||
          word.id < 1 ||
          seenWordIds.has(word.id) ||
          typeof word.position !== 'number' ||
          !Number.isInteger(word.position) ||
          word.position !== expectedWordPosition ||
          typeof word.text_uthmani !== 'string' ||
          word.text_uthmani.length === 0 ||
          !isSourceWordAudio(word.audio_url)
        ) {
          throw new ContentUnavailableError('invalid-data', 'A word has an invalid response shape.');
        }

        seenWordIds.add(word.id);
        expectedWordPosition += 1;
        return {
          id: String(word.id),
          position: word.position,
          textUthmani: word.text_uthmani,
          audioUrl: toWordAudioReference(word.audio_url),
          translationText: parseWordTranslation(word.translation),
        };
      });

    if (words.length === 0) {
      throw new ContentUnavailableError('invalid-data', 'An ayah contains no source words.');
    }

    if (
      typeof verse.text_uthmani_tajweed !== 'string' ||
      !isValidTajweedText(verse.text_uthmani_tajweed, words, verse.verse_number)
    ) {
      throw new ContentUnavailableError('invalid-data', 'An ayah has invalid Tajweed text.');
    }

    return {
      ayahNumber: verse.verse_number,
      words,
      tajweedText: verse.text_uthmani_tajweed,
    };
  });

  return {
    surahNumber: requestedSurah,
    nameArabic: chapterPayload.chapter.name_arabic,
    revelationPlace: chapterPayload.chapter.revelation_place,
    sourceId: SOURCE_ID,
    contentVersion: CONTENT_VERSION,
    ayahCount: ayahs.length,
    ayahs,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseWordTranslation(value: unknown): QuranWord['translationText'] {
  if (!isRecord(value) || typeof value.text !== 'string') {
    return null;
  }
  const text = value.text.trim();
  return text.length === 0 ? null : text;
}

/**
 * The word-meaning source lays every entry out on its own line as
 * `الكلمة: معناها.`, where the gloss itself may contain further colons. Only a
 * line with a non-empty key and gloss is kept.
 */
function parseWordMeanings(value: string): AyahWordMeaning[] {
  const meanings: AyahWordMeaning[] = [];
  for (const line of value.split('\n')) {
    const entry = line.trim();
    const separator = entry.indexOf(':');
    if (separator < 1) {
      continue;
    }
    const word = entry.slice(0, separator).trim();
    const meaning = entry.slice(separator + 1).replace(/\s+/g, ' ').trim();
    if (word.length > 0 && meaning.length > 0) {
      meanings.push({ word, meaning });
    }
  }
  return meanings;
}

function stripMarkup(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesExactArabicSearch(query: string, ayahText: string): boolean {
  const queryWords = getArabicSearchWords(query);
  const ayahWords = getArabicSearchWords(ayahText);

  if (queryWords.length === 0 || queryWords.length > ayahWords.length) {
    return false;
  }

  return ayahWords.some((_, start) =>
    queryWords.every((word, offset) => ayahWords[start + offset] === word),
  );
}

function getArabicSearchWords(value: string): string[] {
  const normalized = value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱى]/g, (letter) => letter === 'ى' ? 'ي' : 'ا');
  return normalized.match(/[\u0621-\u064A\u0671-\u06D3]+/g) ?? [];
}

function assertAyahReference(surahNumber: number, ayahNumber: number): void {
  if (
    !Number.isInteger(surahNumber) ||
    surahNumber < 1 ||
    surahNumber > 114 ||
    !Number.isInteger(ayahNumber) ||
    ayahNumber < 1
  ) {
    throw new RangeError('Surah and ayah numbers must be valid positive integers.');
  }
}

function isSafeWordAudioPath(value: string): boolean {
  return /^wbw\/\d{3}_\d{3}_\d{3}\.mp3$/.test(value);
}

/**
 * The source reports "no recording for this word" either as null or as an
 * empty string, depending on the word. Both mean the same thing, so both are
 * accepted here and normalized to null once stored.
 */
function isSourceWordAudio(value: unknown): boolean {
  if (value === null || value === '') {
    return true;
  }
  return typeof value === 'string' && isSafeWordAudioPath(value);
}

function toWordAudioReference(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function padToThree(value: number): string {
  return String(value).padStart(3, '0');
}

function isSafeAudioPath(value: string): boolean {
  if (/^(?:[A-Za-z0-9_-]+\/){2,3}\d{6}\.mp3$/.test(value)) {
    return true;
  }
  return /^\/\/mirrors\.quranicaudio\.com\/everyayah\/Husary_(?:64kbps|Muallim_128kbps)\/\d{6}\.mp3$/.test(
    value,
  );
}

function isValidTajweedText(
  value: string,
  words: QuranSurah['ayahs'][number]['words'],
  ayahNumber: number,
): boolean {
  const endMarker = value.match(/<span class=end>([^<>]+)<\/span>\s*$/)?.[1];
  const arabicNumber = String(ayahNumber).replace(/[0-9]/g, (digit) =>
    String.fromCharCode(0x0660 + Number(digit)),
  );
  const markup = value.match(/<[^>]*>/g) ?? [];
  const tajweedWordCount = value
    .replace(/<span class=end>[^<>]*<\/span>/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0 && !(token.length === 1 && token.charCodeAt(0) === 0x06de))
    .length;
  let tajweedDepth = 0;
  let endDepth = 0;
  for (const tag of markup) {
    if (/^<tajweed class=[a-z_]+>$/.test(tag)) {
      if (endDepth !== 0) {
        return false;
      }
      tajweedDepth += 1;
    } else if (tag === '</tajweed>') {
      if (tajweedDepth === 0) {
        return false;
      }
      tajweedDepth -= 1;
    } else if (tag === '<span class=end>') {
      if (tajweedDepth !== 0 || endDepth !== 0) {
        return false;
      }
      endDepth = 1;
    } else if (tag === '</span>') {
      if (endDepth !== 1) {
        return false;
      }
      endDepth = 0;
    } else {
      return false;
    }
  }
  return (
    tajweedDepth === 0 &&
    endDepth === 0 &&
    endMarker === arabicNumber &&
    tajweedWordCount === words.length &&
    value.replace(/<[^>]*>/g, '').trim().length > 0
  );
}

export const quranContentProvider = new QuranComContentProvider();
