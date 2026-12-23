# Licensing and Attribution

This app **does bundle content**. Quran text, tafsir, word meanings,
surah topics, Shuba differences, fonts, reciter portraits, adhan audio
and images, tajweed images, and Hisn al-Muslim azkar ship inside the app,
alongside content fetched, streamed, downloaded, or cached at runtime.
An earlier version of this document denied that bundled content existed;
that was wrong and has been corrected. `docs/data-sources.md` carries
the same inventory with declared sources, sizes, and counts, verified
against the working tree on 2026-12-19. The two documents must agree;
if they ever differ, treat both as unverified until reconciled.

Rights-status wording used in both documents:

- **Documented** — a source and a named license/notice are recorded in
  the repository. This records the claim; it is not an independent legal
  verification of the claim.
- **Undocumented** — a source is declared (or none is), but no license or
  permission for bundling/redistribution is recorded in the repository.
- **Needs proof** — a rights claim exists in code or settings, but
  without a verifiable record (per-file source, license text, or
  permission).

## Bundled content and rights status

| Group | What ships | Declared source | Rights status |
|---|---|---|---|
| Quran text | `src/features/offline-data/quran-text.json`, 1,363,864 bytes, 114 surahs / 6,236 ayahs | Quran.com `text_uthmani` (`src/features/offline-data/index.ts`) | **Undocumented — needs proof.** No license, corpus version, or checksum recorded. |
| Tafsir «التفسير الميسر» | `src/features/offline-data/tafsir-muyassar.json`, 2,051,773 bytes, 5,278 entries / 6,236 ayahs | Quran.com resource 16 (`index.ts`) | **Undocumented — needs proof.** |
| Word meanings «السراج» | `src/features/offline-data/word-meanings.json`, 552,414 bytes, 6,236 blocks | QuranEnc (`index.ts`) | **Undocumented — needs proof.** |
| Word meanings, Tafsir Center | `src/features/offline-data/word-meanings-tafsir.json`, 8,009,218 bytes, 6,236 blocks | Tafsir Center for Quranic Studies, credited in settings | **Documented (declared CC BY 4.0).** Verify attribution completeness before release. |
| Surah topics | `src/features/surah-topics/data/surah-topics.dataset.json` + duplicated `.ts`, 799,243 + 800,057 bytes, 114 surahs / 1,054 sections, meta v1.1.0 | QUL (Tarteel AI) Ayah Themes, declared as 1,049 segments in `sources.ts`, plus six hand-curated surahs per dataset meta; Tanzil cited as canonical text | **Undocumented — needs proof.** "Open data" is stated; no license is named for the dataset, its Arabic adaptation, or the hand-curated sections. |
| Shuba differences and their book | `assets/shuba/hafs-shuba-diff.json`, 55,826 bytes, 542 ayahs / 625 marked words | «أحسن صحبة في رواية الإمام شعبة», توفيق إبراهيم ضمرة, عمّان 2007, ص 31–79 (file header, v3) | **Undocumented — needs proof.** Published book; no permission recorded. |
| Shuba font | `assets/shuba/uthmanic-shuba-subset.ttf`, 137,540 bytes, plus generated base64 copy (183,769 bytes) | Subset of the KFGQPC Uthmanic Shuba font (generated file header) | **Undocumented — needs proof.** No font license or subsetting/redistribution permission recorded. |
| Other bundled font | `assets/fonts/ArefRuqaa-Regular.ttf`, 110,696 bytes | None declared | **Undocumented — needs proof.** |
| Uthmani font | `assets/fonts/UthmanicHafs1Ver18.ttf`, 242,368 bytes, SHA-256 `a0636e68…bec3a` | KFGQPC HAFS Uthmanic Script v0.18 (King Fahd Complex), copy obtained 2026-12-23 from the Quran Foundation font CDN documented for app integration; full record in `docs/uthmanic-font.md`, licence text in `assets/fonts/UthmanicHafs-LICENSE.txt` | **Documented (KFGQPC EULA embedded in the font).** Free use/copy/distribution, unmodified, not sold, attributed in settings. Not open-source; the font's own copyright notice carries a conflicting "may not be reproduced" wording — see `docs/uthmanic-font.md`. No written approval specific to this app. |
| Reciter portraits | 36 bundled image files in `assets/images/reciters/` (1,080,723 bytes); 41 registry entries in `src/features/quran/services/reciter-portraits.ts` | Per-entry URLs in the registry | **Mixed.** 20 entries (15 unique images) state a license. **21 entries (21 unique images) are marked "Unverified" / "Not stated… used at the owner's decision" in the registry itself.** Portraits are bundled, not streamed; settings credits cover only a subset. |
| Adhan audio | 5 bundled `.ogg` recordings in `assets/adhan/`, 9,114,929 bytes | `src/features/prayer/data/adhan-media.ts`: madinah (ejaz215, Freesound, CC BY 3.0), makkah (Seyfula Islam, Wikimedia Commons, CC BY 3.0), calm (free-to-use claim, no source), alafasy + fajr alafasy (archive recording, owner's responsibility, no license) | **Mixed.** 2 of 5 documented as CC BY 3.0; **3 of 5 undocumented — need proof.** |
| Adhan images | 22 bundled photos in `assets/adhan/images/`, 5,049,769 bytes | Code comment: first 8 are CC0 Wikimedia Commons photos; 14 `user_*.jpg` picked by the user | **Needs proof.** No per-file source URLs for the 8; no rights record for the 14. |
| Tajweed images | 7 bundled images in `assets/tajweed/`, 4,662,585 bytes | None declared | **Undocumented — needs proof.** |
| Hisn al-Muslim azkar | `src/features/azkar/data/hisn-azkar.ts`, 48,489 bytes, 141 items | asellam/HisnElMuslim, trimmed by `scripts/build-hisn.py` | **Documented.** MIT License, full notice in `NOTICE-HISN.md`. |
| Other bundled audio | `assets/sounds/tasmi3-start.wav`, 8,862 bytes | None declared | **Undocumented — needs proof.** |
| Surah header ornament and surah names | Reader vector/text assets, not separately inventoried | Settings credits only: Madinah Mushaf ornament (King Fahd Complex) via quran-ws/quran-assets; QUL surah names CC BY 4.0; Al-Fatiha by RNRCTG, CC BY-SA 4.0 | **Needs proof.** No file-level record in `docs/`; no license stated for the ornament. |
| Word timings (bundled data) | Timing datasets in `src/features/quran/services/` | QUD Technologies, credited in settings | **Documented (declared QUA Dataset License 1.0)** under its conditions below. |
| Vendored guideway | `src/features/onboarding/guideway/`, 18 files, v0.4.1 | Upstream declared in its `PATCHES.md` | **Needs proof.** No license file vendored with the copy. |
| Project `LICENSE` | Root `LICENSE` file | MIT text, Copyright © 2015–present 650 Industries, Inc. (aka Expo) | **Documented note:** this is the Expo template license, not a license granted by this project; it covers neither the app's own code nor any bundled content. |

The four `offline-data` JSON files total 11,977,269 bytes (~12 MB);
`assets/` totals about 25.4 MB.

## Runtime content

Separately from the bundled corpus, the reader downloads Quran.com API
v4 Mushaf 19 page data and the corresponding QCF Tajweed V4 page font
from Quran Foundation and caches pages the user has opened in on-device
SQLite; recitation and word audio stream at playback time and
recitations can be downloaded by the user for offline listening. This
on-device caching and runtime delivery do not grant redistribution
rights and do not cure the undocumented status of bundled copies.

Before a source is imported, bundled, cached offline, redistributed, or
shown in production:

1. Review the current source license and terms for the exact content, including the Quran.com [Terms of Service](https://quran.com/terms-and-conditions) and Quran Foundation [API documentation](https://api-docs.quran.foundation/).
2. Verify commercial-use, offline-caching, bundling, and redistribution permissions separately.
3. Preserve required text, reciter, translator, and publisher attribution.
4. Record the canonical source, version, checksum, license, and required notices in `docs/data-sources.md`.
5. Obtain scholarly/content review for Quranic and Tajweed datasets where required.

Quran.com API availability is not by itself confirmation that content
can be bundled, redistributed, cached offline, or used commercially.
The published terms limit service content to personal, non-commercial
use; confirm the applicable rights before distributing this app. This
applies directly to the bundled Quran text and «التفسير الميسر», whose
declared source is that API. Reciter recordings may have separate
rights and attribution requirements and must be reviewed individually.

The page endpoint uses the public Quran.com API v4 and is not the
OAuth-protected Quran Foundation Content API; anonymous availability is
not guaranteed. Each QCF page font is fetched from
`verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/p{page}.woff2`.
Local caching is for pages the user has opened; it does not grant
redistribution rights or permit bundling the page data or font.

## Reciter portraits

Portraits ship as bundled image files (36 files, 41 registry entries);
they are not streamed. Each registry entry in
`src/features/quran/services/reciter-portraits.ts` carries a source URL,
credit, and license string. Twenty entries (15 unique images) state a
license — public domain, CC0, CC BY / CC BY-SA, GODL-India, or
"copyrighted free use" — including the nine Wikimedia Commons portraits
previously listed here (Abdul Basit, as-Sudais, Al-Husary, Bandar
Baleela, Islam Sobhi, Maher Al Muaiqly, al-Minshawi, Saud al-Shuraim,
Yasser al-Dosari). The remaining **21 entries (21 unique images) are
explicitly marked unverified or not stated in the registry and are
shown in the app anyway**; an earlier claim that portraits without a
verified source are not shown was wrong. The settings credits name only
a subset of portraits, so in-app attribution is incomplete. Review each
source page and its current license terms before redistribution, and
obtain permission or replace every unverified portrait.

## Release gate

**Do not ship or distribute this app — store release, APK, OTA update,
or any other redistribution — until the rights for every bundled group
marked "undocumented" or "needs proof" above have been proven and
recorded, or the content has been removed or replaced with content
whose rights are documented.** This gate applies in particular to:

- the bundled Quran text and «التفسير الميسر» taken from the Quran.com API;
- «السراج» word meanings (QuranEnc) and the QUL surah-topics dataset;
- the Shuba differences taken from the book «أحسن صحبة» and the KFGQPC
  Uthmanic Shuba subset font (and the Aref Ruqaa font);
- the 21 unverified reciter portraits;
- the undocumented adhan recordings (calm, alafasy, fajr alafasy), the
  adhan images without per-file records, the tajweed images, and
  `tasmi3-start.wav`;
- the surah header ornament, the vendored guideway copy without its
  license, and the Expo-template `LICENSE` standing in for a project
  license.

Documented items (Tafsir Center CC BY 4.0, Hisn al-Muslim MIT, QUD
timings, the CC BY 3.0 adhan recordings, and the licensed portraits)
may ship only with their attribution and license conditions actually
satisfied in the app. Direct API display, streaming, downloading, and
on-device caching also remain subject to each source's terms.

## Word timings (QUD Technologies)

The word timings bundled for the recordings of محمد زاهر البارقي (سورة كاملة) and of the Shubah reciter come from the Quranic Universal Aligner of QUD Technologies (<https://qud.dev>). Under the QUA Dataset License 1.0 the app stays free, the timing feature is not gated, QUD Technologies is credited in the credits screen, and the timings are never offered as a downloadable file. The recordings themselves are streamed from archive.org (`002-1446`) and mp3quran.net; no recitation audio for these recordings is bundled (adhan audio and `tasmi3-start.wav` are bundled — see the inventory).
