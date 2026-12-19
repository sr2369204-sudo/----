# Data Sources

This document records what content the app actually ships and where each
dataset is declared to come from. It corrects an earlier version that
described the app as if no Quran text, tafsir, or audio were bundled: that
was wrong. The app **does** bundle Quran text, tafsir, word meanings,
surah topics, Shuba differences, fonts, portraits, adhan audio and images,
tajweed images, and Hisn al-Muslim azkar, in addition to content fetched
or streamed at runtime.

Inventory verified against the working tree on 2026-12-19 (file names,
sizes, and counts read from the repository; no content was altered).
`docs/licensing.md` carries the same inventory with rights status and the
release gate. The two documents must agree; if they ever differ, treat
both as unverified until reconciled.

Rights-status wording used in both documents:

- **Documented** — a source and a named license/notice are recorded in the
  repository. This records the claim; it is not an independent legal
  verification of the claim.
- **Undocumented** — a source is declared (or none is), but no license or
  permission for bundling/redistribution is recorded in the repository.
- **Needs proof** — a rights claim exists in code or settings, but without
  a verifiable record (per-file source, license text, or permission).

## Bundled content inventory

| Group | Bundled files | Size / count (verified) | Declared source | Rights status |
|---|---|---|---|---|
| Quran text | `src/features/offline-data/quran-text.json` | 1,363,864 bytes; 114 surahs, 6,236 ayahs | Quran.com `text_uthmani`, declared in `src/features/offline-data/index.ts` | **Undocumented — needs proof.** No license, version, or checksum recorded. Quran.com terms limit service content to personal, non-commercial use (see below); bundling/redistribution rights are not established. |
| Tafsir «التفسير الميسر» | `src/features/offline-data/tafsir-muyassar.json` | 2,051,773 bytes; 5,278 entries mapped to 6,236 ayahs | Quran.com resource 16, declared in `src/features/offline-data/index.ts` | **Undocumented — needs proof.** No license or redistribution permission recorded. |
| Word meanings «السراج في بيان غريب القرآن» | `src/features/offline-data/word-meanings.json` | 552,414 bytes; 6,236 ayah blocks | QuranEnc, declared in `src/features/offline-data/index.ts` | **Undocumented — needs proof.** No license recorded. |
| Word meanings, Tafsir Center | `src/features/offline-data/word-meanings-tafsir.json` | 8,009,218 bytes; 6,236 ayah blocks | Tafsir Center for Quranic Studies (tafsir.net), declared in `src/features/offline-data/index.ts` and credited in `src/app/settings.tsx` | **Documented (declared CC BY 4.0).** Keep the in-app attribution; verify it satisfies the license before release. |
| Surah topics | `src/features/surah-topics/data/surah-topics.dataset.json` and the duplicated `surah-topics.dataset.ts` | 799,243 + 800,057 bytes; 114 surahs, 1,054 sections; dataset meta version 1.1.0 | QUL (Tarteel AI) Ayah Themes, declared as 1,049 segments in `src/features/surah-topics/data/sources.ts`; dataset meta says six surahs are hand-curated and the rest come from QUL, which accounts for the 1,054 total. `sources.ts` also cites Tanzil (Uthmani, Hafs, ed. 1.0.2) as canonical text and classical works as evidence | **Undocumented — needs proof.** "Open data" is stated but no license is named for the QUL dataset, the Arabic adaptation, or the hand-curated sections. |
| Shuba differences and their book | `assets/shuba/hafs-shuba-diff.json` | 55,826 bytes; 542 ayahs, 625 marked words | Declared in the file header: «أحسن صحبة في رواية الإمام شعبة», توفيق إبراهيم ضمرة, عمّان 2007, فصل الكلمات المشكلة (ص 31–79), file version 3 | **Undocumented — needs proof.** A published book is the declared source; no license or permission is recorded. |
| Shuba font | `assets/shuba/uthmanic-shuba-subset.ttf`, plus the generated `src/features/reader/assets/shuba-subset-font-base64.ts` (183,769 bytes) | 137,540 bytes (TTF) | Declared in the generated file's header as a subset of the KFGQPC Uthmanic Shuba font | **Undocumented — needs proof.** No font license, source URL, or subsetting/redistribution permission recorded. |
| Other bundled font | `assets/fonts/ArefRuqaa-Regular.ttf` (used for adhan calligraphy) | 110,696 bytes | No source declared in the repository | **Undocumented — needs proof.** |
| Reciter portraits | `assets/images/reciters/` (36 image files), registered in `src/features/quran/services/reciter-portraits.ts` | 36 files, 1,080,723 bytes; 41 registry entries over 36 unique images | Per-entry source URLs in the registry (Wikimedia Commons, Assabile, Wikipedia, way2quran, tvquran, a YouTube channel, others) | **Mixed.** 20 entries (15 unique images) state a license (public domain, CC0, CC BY/BY-SA, GODL-India, "copyrighted free use"). **21 entries (21 unique images) are explicitly marked "Unverified" or "Not stated… used at the owner's decision"** in the registry itself. Portraits are bundled files, not streamed. The settings credits name only a subset, so in-app attribution is incomplete. |
| Adhan audio | `assets/adhan/*.ogg` (5 recordings: calm, madinah, makkah, alafasy, fajr alafasy) | 5 files, 9,114,929 bytes | Declared in `src/features/prayer/data/adhan-media.ts`: madinah = ejaz215 on Freesound (CC BY 3.0); makkah = Seyfula Islam on Wikimedia Commons (CC BY 3.0); calm = described as a free-to-use recording with no source named; alafasy and fajr alafasy = archive recording, "at the user's/owner's responsibility", no license named | **Mixed.** 2 of 5 documented as CC BY 3.0 (keep credits). **3 of 5 undocumented — need proof** (calm, alafasy, fajr alafasy). |
| Adhan images | `assets/adhan/images/` (22 photos) | 22 files, 5,049,769 bytes | Code comment in `adhan-media.ts`: the first 8 are public-domain (CC0) Wikimedia Commons photographs; the 14 `user_*.jpg` are photos the user picked himself | **Needs proof.** No per-file source URLs are recorded for the 8 claimed-CC0 photos, and no rights record exists for the 14 `user_*` photos. |
| Tajweed images | `assets/tajweed/` (7 images) | 7 files, 4,662,585 bytes | No source declared in the repository | **Undocumented — needs proof.** |
| Hisn al-Muslim azkar | `src/features/azkar/data/hisn-azkar.ts` | 48,489 bytes; 141 items | asellam/HisnElMuslim, declared in the file header and `NOTICE-HISN.md`; generated/trimmed by `scripts/build-hisn.py` | **Documented.** MIT License with the full notice in `NOTICE-HISN.md` (Copyright © 2021 Abdellah SELLAM). The trimming is a content-review question, not a license gap. |
| Other bundled audio | `assets/sounds/tasmi3-start.wav` | 8,862 bytes | No source declared in the repository | **Undocumented — needs proof.** |
| Surah header ornament and surah names | Vector/text assets rendered by the reader (no separate inventory record) | Not separately counted | Declared only in the settings credits (`src/app/settings.tsx`): ornament from the Madinah Mushaf (King Fahd Complex) via quran-ws/quran-assets; surah names in mushafic script from QUL (CC BY 4.0); Al-Fatiha from RNRCTG on Wikimedia Commons (CC BY-SA 4.0) | **Needs proof.** The settings declaration exists, but there is no file-level source/license record in `docs/`, and the King Fahd Complex ornament has no stated license. |
| Word timings (bundled data, not audio) | Timing datasets in `src/features/quran/services/` (e.g. Barqi, Shuba) | See per-recording notes below | QUD Technologies (Qur'anic Universal Aligner / Audio), credited in settings | **Documented (declared QUA Dataset License 1.0)** under its conditions: app stays free, feature not gated, QUD credited, timings never offered as a downloadable file. |
| Vendored code: guideway | `src/features/onboarding/guideway/` (18 files) | guideway 0.4.1, per its `PATCHES.md` | Upstream declared in `PATCHES.md` (github.com/claudiusararu/guideway) | **Needs proof.** No license file is vendored with the copy. |
| Project `LICENSE` file | `LICENSE` at repository root | — | MIT text with Copyright © 2015–present 650 Industries, Inc. (aka Expo) | **Note, documented as-is:** this is the Expo template license, not a license granted by this project. It does not license the app's own code or any bundled content. |

Bundled offline data total: the four `offline-data` JSON files are
11,977,269 bytes (~12 MB). `assets/` as a whole is about 25.4 MB
(25,438,208 bytes), dominated by adhan audio/images, tajweed images, and
reciter portraits.

## Runtime (not bundled) content

Bundling is not the only delivery path. The reader also:

- downloads Quran.com API v4 Mushaf 19 page data and the matching QCF
  Tajweed V4 page font (`p{page}.woff2` from
  `verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/`) and caches
  pages the user has opened in on-device SQLite, so visited pages reopen
  offline;
- streams recitation and word audio at playback time, and offers
  user-initiated downloads of recitations for offline listening;
- fetches chapter/verse data (Uthmani text, `text_uthmani_tajweed`,
  translations/word information) from the Quran.com API.

Runtime delivery and on-device caching do not grant redistribution
rights, and do not cure the undocumented status of the bundled copies of
the same or similar content. Each source's terms still apply (see
`docs/licensing.md`).

## Source review checklist

Before importing, bundling, caching offline, redistributing, or showing
in production any source, record its canonical endpoint or dataset
release, schema, version/checksum, license, attribution, and
caching/redistribution terms in this document, and its rights status in
`docs/licensing.md`. Do not publish unreviewed content as complete or
certified. For the groups already bundled above, this record is
incomplete wherever the status is "undocumented" or "needs proof" —
completing it (or removing/replacing the content) is a release-gate
item, not a formality.

## Quran.com API

- API base URL: <https://api.quran.com/api/v4>
- Chapter directory: `GET /chapters?language=ar`
- Chapter metadata: `GET /chapters/{id}?language=ar`
- Uthmani words: `GET /verses/by_chapter/{id}?language=ar&words=true&word_fields=text_uthmani&per_page=300`
- Uthmani Tajweed markup: add `fields=text_uthmani_tajweed` to the verse request.
- Reciter directory: `GET /resources/chapter_reciters?language=ar`
- Ayah audio: `GET /recitations/{reciter_id}/by_ayah/{surah}:{ayah}`
- Word audio: source word `audio_url` paths are streamed from the Quran.com audio CDN.
- Mushaf page: `GET /verses/by_page/{1..604}?language=ar&mushaf=19&words=true&word_fields=code_v2%2Ctext_uthmani%2Caudio_url&fields=text_uthmani_tajweed&per_page=300`
- Surah start location: `GET /verses/by_chapter/{id}?fields=page_number&per_page=1`
- Juz start location: `GET /verses/by_juz/{id}?fields=page_number&per_page=1`
- Page font: `https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/p{page}.woff2`
- A live request to the chapter 1 endpoint returned all seven verses without authentication; the API advertises permissive CORS for web clients.
- The app requests data directly and validates chapter identity, verse count/order, word IDs/positions, and non-empty Uthmani text before display.
- Mushaf pages use source page numbers, verse keys, word IDs, line numbers, and `code_v2` glyphs. Source line numbers and their gaps control row placement; source order controls word flow within each row.
- Quran.com page records do not supply printed horizontal coordinates or title-frame artwork. The app does not claim pixel-identical reproduction; it does not invent word coordinates or apply line justification to imitate them.
- Page data and its page-specific font are stored in the local SQLite page cache after download. This is an on-demand cache of visited pages; it sits alongside, and does not replace, the bundled offline corpus inventoried above.
- In the verse reader, Tajweed tags are parsed as text, never rendered as HTML. In Mushaf page mode, Tajweed colors come from the source QCF COLRv1 font palette, with a grayscale toggle and explanatory legend.
- Recitation audio streams at playback time and can be downloaded by the user for offline listening; adhan audio and `tasmi3-start.wav` are bundled files (see inventory). The selected reciter applies to ayah audio; word-level clips use the source's provided word recording.
- The reader filters out reciters whose verse-audio endpoint returns HTTP 404. Quran.com may return protocol-relative audio URLs from `mirrors.quranicaudio.com`; only the verified Husary mirror paths are accepted.
- Quran.com's terms state that service content is for personal, non-commercial use. Confirm the current API, local-cache, font, bundling, and content rights for the intended distribution; public availability alone does not grant redistribution rights. This applies in particular to the bundled `quran-text.json` and `tafsir-muyassar.json`, whose declared source is this API.
- `api-v4` identifies the API schema, not a Quran corpus release or checksum. No corpus version or checksum is recorded for any bundled dataset.

## Word timings of the Barqi recording

- Recording: `https://archive.org/download/002-1446/` (114 files, one per surah; only `002.mp3` is named that way, so the app keeps one URL per surah). Read 9 Dec 2026.
- Timings: `src/features/quran/services/barqi-word-timings-data.ts`, measured on those exact files with the Quranic Universal Aligner (`https://aligner.qud.dev`, QUD Technologies) on 9 Dec 2026: 114 surahs, 6234 ayat, 80943 words.
- Coverage: the recording has no basmala in سورة الفاتحة (its file opens on ١:٢) and does not recite ayah ١٥:٢٠; both carry no span, as the app's owner chose. Ten surahs (6, 7, 9, 10, 14, 20, 23, 25, 96, 97) carry overlapping spans where the reciter repeated a passage; the spans were kept as measured rather than guessed at.
- The aligner counts words its own way, so a surah's word pairs are only read as word positions when their number equals the printed words of that ayah (83% of the ayat sampled across surahs 2, 3, 12, 18, 36, 55, 67, 78, 90 and 112); otherwise the reader marks the ayah frame only.
- Licence: QUA Dataset License 1.0. The app stays free, the feature is not gated, QUD Technologies is credited in the credits screen, and the timings are never offered as a file to download.
