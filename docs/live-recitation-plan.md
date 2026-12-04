# Live recitation correction - design and measured facts

Written after the first attempt was removed from the app. Everything here is
either measured on this machine or read from the code that is in the repo. Where
it is an estimate, it says so.

## What was removed and why

The first attempt cut the microphone recording into fixed windows by stopping and
restarting the recorder every couple of seconds. On Android that path is
`MediaRecorder`-based: each stop finalises a file, failures are swallowed by
expo-audio, and the microphone is silent during the hand-over. Measured here:

- whisper-large-v3-turbo on a 13 s ayah as independent 2 s windows:
  4 substitutions, 7 inserted words, 2 windows hallucinated outright.
- FastConformer (NeMo) on the same windows: 5 substitutions, 2 deletions,
  half the windows returned nothing.
- The same audio as one whole ayah: whisper-large-v3-turbo and
  whisper-base-ar-quran both correct, FastConformer 95.8%.

The engine was never the bottleneck. Short independent windows are.

## Audio path

Use `useAudioStream` from `expo-audio` (SDK module, present in Expo Go):
it delivers live PCM buffers to JavaScript (`onBuffer`) and can also write one
continuous WAV file for playback. Nothing is stopped or restarted to obtain a
window.

- Request 16 kHz, mono, `int16`.
- Keep a ring buffer in JS. Detect the end of a phrase from the PCM energy we
  already hold (no dependence on the recorder's metering API, which reported
  nothing useful on the test device).
- Cut a phrase when energy has been below the floor for ~450 ms after at least
  ~700 ms of speech, with a hard cap of 12 s and a 300 ms tail kept for the
  next phrase.
- Encode the phrase as WAV in JS (44-byte header + PCM), base64, POST to the
  Worker. One request per phrase, no per-window rotation.

Measured cost of one phrase request (16 kHz mono, 32 kbps m4a today; WAV is
larger but needs no encoder): Worker round trip 0.8-1.5 s for 2-13 s of audio.

## Position detection (the backbone)

The app must find where he is from the words he says, not from the page he is
looking at.

Data: the bundled Uthmani text (`src/features/offline-data/quran-text.json`,
6236 ayahs, ~78k words) and the existing normaliser (`normalizeWord`: diacritics,
alef forms, hamza, ta-marbuta, small high letters).

1. **Index.** Build once, at build time, a trigram index over normalized words:
   `3-word phrase -> list of (surah, ayah, wordIndex)`. ~78k entries. Ship it as
   a compact JSON next to the text, or build it on first launch in ~1-2 s.
2. **Lock.** From the first phrase with at least 4 heard words: take its
   trigrams, gather candidate positions, and score each candidate by aligning
   the whole phrase against the text around it (+/- 12 words) with the existing
   `alignRecitation`. Lock only when the best candidate clears a score threshold
   *and* beats the runner-up by a margin. Otherwise stay `unlocated` and keep
   listening.
3. **Track.** Once locked, each phrase is aligned against a local window of the
   text (cursor .. cursor + phrase length + 8, with a 2-word backtrack for the
   seam). Skipping forward and going back are allowed within the window; a jump
   beyond it is a re-lock, which uses step 2 again.
4. **Re-lock.** Two consecutive phrases below the score threshold means he moved
   (new surah, new page, or the lock was wrong): go back to `unlocated` and
   search again. A wrong position is never shown as certain - his explicit rule.
5. **Page follow.** When the cursor enters an ayah that is not on the rendered
   page, turn the page through the reader's existing navigation and repaint the
   word states through the page's existing overlay injection.
6. **Resume.** Persist `{surah, ayah, wordIndex, at}` in SQLite after each
   locked phrase, so a pause or an app restart resumes where he stopped.

## What the screen shows

His rule, said twice: **the page must not change**. The mushaf keeps its exact
design, font, frame, spacing and gestures. While he recites, the only thing that
changes is the colour of a word, and every word returns to normal when he stops.

- matched: green
- a confirmed difference: red
- uncertain, or not reached yet: the word as it is

Nothing is drawn on the page itself: no cards, no counters, no lists, no overlay
that shifts the text, no change to the page chrome. The word states are classes
on the word elements the page already has (`word-<id>`), so the page's own layout
is untouched by construction.

The status he asked for - listening, processing, matched count, differences count
- is one thin strip **outside** the page, in the space the reader already uses
for its own controls, so it never covers a line of the mushaf and never moves it.

## Order of work

1. Position index + lock/track/re-lock, testable with transcripts only (no
   microphone): feed recorded transcripts, assert the detected position.
2. Audio path (`useAudioStream` -> phrases), with a self-test screen that shows
   buffer counts, phrase sizes and the last transcript, so a failure is visible
   on the device instead of guessed at.
3. Word states on the page (green / red / neutral), plus the status strip
   outside the page. The page's own markup, styles and gestures are not edited
   beyond toggling a class on a word.
4. Scenario tests: slow, fast, skip a word, substitute, add, repeat, stop
   mid-ayah, go back, change surah, background noise.

## Measured reference numbers

48 words, 12 ayahs, one CPU core; "close" counts a single-letter spelling
difference as correct, which is how the app shows it.

| Model | clean strict | clean close | phone strict | phone close | RTF | RAM |
|---|---|---|---|---|---|---|
| whisper-large-v3-turbo (Worker, current) | 89.6% | 100% | 85.4% | 97.9% | 0.26 | n/a |
| tarteel-ai/whisper-base-ar-quran | 91.7% | 100% | 91.7% | 100% | 0.87 | 814 MB |
| FastConformer Quran (NeMo) | 85.4% | 95.8% | 89.6% | 97.9% | 0.05 | 1.6 GB |

Licences: whisper-base-ar-quran Apache-2.0, fastconformer-quran-ar CC-BY-4.0.
The published int8 ONNX export of FastConformer segfaults and its author marks it
unverified; do not build on it.
