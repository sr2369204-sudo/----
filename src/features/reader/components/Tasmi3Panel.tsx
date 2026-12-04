/* eslint-disable react-hooks/refs -- PanResponder callbacks read gesture offsets only during gestures. */
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SeekBar } from '@/components/ui/seek-bar';
import { TASMI3_ENABLED } from '@/features/tasmi3/config';
import { transcribeRecording, Tasmi3Error } from '@/features/tasmi3/services/tasmi3-client';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import type { Tasmi3WordStates } from '@/features/reader/components/MushafPageViewer';
import { SqliteAnnotationRepository } from '@/features/annotations/repositories/sqlite-annotation-repository';
import type { Recording } from '@/features/annotations/types';
import {
  formatRecordingDuration,
  formatRecordingStamp,
} from '@/features/annotations/utils/recordings-format';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import {
  alignChunk,
  alignPartial,
  isCloseWord,
  normalizeWord,
  splitTranscript,
  type ExpectedWord,
} from '@/features/tasmi3/align';
import { useTheme } from '@/hooks/use-theme';

import { friendlyError } from '@/features/errors/friendly-error';
/** Folder inside the document directory that keeps the reader's own recordings. */
const RECORDINGS_DIRECTORY = 'recordings';
/** The panel lists only the newest takes it can show without crowding. */
const RECENT_RECORDINGS_LIMIT = 3;
/**
 * Segmentation of the live take.
 *
 * A segment is closed at a pause, not on a clock. A fixed cut lands in the
 * middle of a word, and a fragment that starts mid-word is exactly what makes
 * the recogniser answer with something that was never said; a pause-based cut
 * hands it whole phrases, which it transcribes accurately and returns faster.
 */
/** Quiet for this long after speech closes the segment. */
const PAUSE_MS = 600;
/** Speech shorter than this is not worth a request. */
const MIN_SPEECH_MS = 700;
/** Level, in dBFS, above which the microphone is hearing a voice. */
const SPEECH_DB = -38;
/**
 * True in Expo Go, where the on-device engine cannot exist at all.
 *
 * Its native module is absent, and asking for it there does not fail fast: it
 * starts an 80 MB model download first. That await used to sit in front of the
 * window timer, which is why a take could hear nothing at all.
 */
const IS_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
/** One window of audio. Short on purpose: the answer lands one window later. */
const WINDOW_MS = 2000;
/** How many words past the cursor a phrase may reach. */
const LOOKAHEAD_WORDS = 8;
/** How many words before the cursor a window may re-read, for the seam. */
const BACKTRACK_WORDS = 2;
/** Below this a window is a header with no audio in it; it is not sent. */
const MIN_WINDOW_BYTES = 1200;
/**
 * Speech, not music: 16 kHz mono is what the recogniser wants anyway, and a
 * small file is most of the difference between a fast answer and a slow one.
 */
const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
};

type Props = {
  visible: boolean;
  scope: RecitationScope;
  /** Words of the scope, in order; null until they are known. */
  expectedWords: ExpectedWord[] | null;
  /** Called with the words he has recited and the ones that came back wrong. */
  onWords: (states: Tasmi3WordStates) => void;
  onHide: () => void;
  onReveal: () => void;
  onExit: () => void;
};

/** What the small status line says while a segment is being checked. */
type CheckState = 'idle' | 'running' | 'done';

export function Tasmi3Panel({
  visible,
  scope,
  expectedWords,
  onWords,
  onHide,
  onReveal,
  onExit,
}: Props) {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const database = useSQLiteContext();
  const queryClient = useQueryClient();
  const repository = useMemo(() => new SqliteAnnotationRepository(database), [database]);
  // Metering is what makes pause detection possible: without the level there
  // is no way to hear where a phrase ends except by guessing a duration.
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 200);
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);
  const recordingsQuery = useQuery({
    queryKey: ['recordings', 'recent'],
    queryFn: () => repository.listRecentRecordings(RECENT_RECORDINGS_LIMIT),
  });
  const recordings = useMemo(() => recordingsQuery.data ?? [], [recordingsQuery.data]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkState, setCheckState] = useState<CheckState>('idle');
  // The panel owns the clock. The recorder's own duration keeps its last value
  // after a stop, and a stop that throws used to leave it counting.
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The live session: the word the check has reached, and the marks so far.
  const live = useRef({
    active: false,
    /** Name shared by every segment of this session, so they stay one take. */
    base: '',
    parts: [] as string[],
    totalMs: 0,
    timer: null as ReturnType<typeof setInterval> | null,
  });
  const cursorRef = useRef(0);
  // Words he recited correctly, and words that came back wrong. A wrong word
  // can be retried in place without losing the words already revealed.
  const revealedRef = useRef<Set<string>>(new Set());
  const wrongRef = useRef<Set<string>>(new Set());
  const checkingRef = useRef(false);
  // Windows waiting for their turn at the transcriber, oldest first.
  const pendingChecks = useRef<string[]>([]);
  const busyRef = useRef(false);
  // Where the voice started and stopped inside the segment being recorded.
  const vad = useRef({ speechStartedAt: 0, lastVoiceAt: 0, silentSince: 0, meterSeen: false });
  // The on-device engine is loaded only when it exists in this binary: in Expo
  // Go the native module is absent, and the panel falls back to the server.
  const deviceEngine = useRef<typeof import('@/features/tasmi3/services/on-device') | null>(null);
  const [onDevice, setOnDevice] = useState(false);
  // A plain switch for the hiding itself, with no microphone and no server, so
  // the page can be shown hidden on its own.
  const [pageHidden, setPageHidden] = useState(false);
  // One line he can read and report: what the last window weighed, what the
  // upload answered, and how many words came back. Hidden until he long-presses
  // the hide switch, so it never clutters a working screen.
  const [diag, setDiag] = useState<{ bytes: number | null; upload: string; words: number | null }>({
    bytes: null,
    upload: '—',
    words: null,
  });
  const [diagVisible, setDiagVisible] = useState(false);
  // Segments of the take being played, and which one is sounding.
  const playbackParts = useRef<{ parts: string[]; index: number } | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [pan] = useState(() => new Animated.ValueXY());
  const panOffset = useRef({ x: 0, y: 0 });
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [measuredSize, setMeasuredSize] = useState({ width: 58, height: 58 });
  const currentRecording = useMemo(
    () => recordings.find((recording) => recording.id === playingId) ?? null,
    [recordings, playingId],
  );
  const isPlayingCurrent = !!currentRecording && playerStatus.playing;
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        // The open panel stays anchored so it never slides while reading; only
        // the collapsed floating button is free to be dragged around.
        onMoveShouldSetPanResponder: (_, gesture) =>
          !expanded && (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6),
        onPanResponderGrant: () => {
          pan.setOffset(panOffset.current);
          pan.setValue({ x: 0, y: 0 });
        },
        onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
          useNativeDriver: false,
        }),
        onPanResponderRelease: (_, gesture) => {
          const rawX = panOffset.current.x + gesture.dx;
          const rawY = panOffset.current.y + gesture.dy;
          const { maxX, minX, maxY, minY } = computeBounds(
            screenWidth,
            screenHeight,
            measuredSize.width,
            measuredSize.height,
            insets.bottom,
          );
          const clampedX = Math.min(Math.max(rawX, minX), maxX);
          const clampedY = Math.min(Math.max(rawY, minY), maxY);
          panOffset.current = { x: clampedX, y: clampedY };
          pan.flattenOffset();
          Animated.spring(pan, {
            toValue: { x: clampedX, y: clampedY },
            useNativeDriver: false,
            friction: 14,
          }).start();
        },
      }),
    [pan, expanded, screenWidth, screenHeight, measuredSize, insets.bottom],
  );

  // Keep the floating control inside the screen whenever its size changes (for
  // example when the playback bar replaces the mic button) so it never spills
  // past an edge.
  useEffect(() => {
    const { maxX, minX, maxY, minY } = computeBounds(
      screenWidth,
      screenHeight,
      measuredSize.width,
      measuredSize.height,
      insets.bottom,
    );
    const rawX = panOffset.current.x;
    const rawY = panOffset.current.y;
    const clampedX = Math.min(Math.max(rawX, minX), maxX);
    const clampedY = Math.min(Math.max(rawY, minY), maxY);
    if (clampedX !== rawX || clampedY !== rawY) {
      panOffset.current = { x: clampedX, y: clampedY };
      pan.flattenOffset();
      Animated.spring(pan, {
        toValue: { x: clampedX, y: clampedY },
        useNativeDriver: false,
        friction: 14,
      }).start();
    }
  }, [screenWidth, screenHeight, measuredSize, insets.bottom, pan]);

  // A take is several segments: when one ends the next starts, so listening
  // back to the recitation is the same continuous audio it was.
  useEffect(() => {
    const playing = playbackParts.current;
    if (!playing || playingId === null || playerStatus.playing) {
      return;
    }
    const duration = playerStatus.duration;
    if (duration <= 0 || playerStatus.currentTime < duration - 0.1) {
      return;
    }
    if (playing.index + 1 >= playing.parts.length) {
      return;
    }
    playing.index += 1;
    player.replace({ uri: playing.parts[playing.index] });
    player.play();
  }, [playerStatus, playingId, player]);

  async function startRecording(): Promise<void> {
    setError(null);
    setCheckState('idle');
    // Show something the instant he taps: the permission, the audio mode and
    // the encoder together take a second or two on a phone.
    setPhase('starting');
    setElapsedMs(0);
    cursorRef.current = 0;
    revealedRef.current = new Set();
    wrongRef.current = new Set();
    pendingChecks.current = [];
    publishWords();
    live.current = {
      active: true,
      base: `tasmi3-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      parts: [],
      totalMs: 0,
      timer: null,
    };
    player.pause();
    setPlayingId(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError('لم يتم منح إذن الميكروفون.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('recording');
      clockRef.current = setInterval(() => setElapsedMs((value) => value + 200), 200);
      onHide();
      setExpanded(true);
      // A recorder only hands over a closed file, so the take is recorded in
      // short windows: each one is closed, sent for transcription, and at once
      // replaced by the next. Nothing here waits for the take to end - the
      // windows are the reason an answer arrives while he is still reciting.
      vad.current = { speechStartedAt: 0, lastVoiceAt: 0, silentSince: 0, meterSeen: false };
      live.current.timer = setInterval(() => {
        void rotateSegment();
      }, WINDOW_MS);
      // The on-device engine is a bonus, and it is never waited for: its model
      // is tens of megabytes and its module is missing in Expo Go. The windows
      // above are already running, so the check is live with or without it.
      if (!IS_EXPO_GO) {
        void (async () => {
          try {
            const engine = await import('@/features/tasmi3/services/on-device');
            await engine.startListening({
              onText: handleHeardText,
              onError: () => setError('السمع وقف. جرّب تبدأ تاني.'),
            });
            if (!live.current.active) {
              await engine.stopListening().catch(() => undefined);
              return;
            }
            deviceEngine.current = engine;
            setOnDevice(true);
            // One engine is enough: the windows stop once the phone listens.
            if (live.current.timer) {
              clearInterval(live.current.timer);
              live.current.timer = null;
            }
          } catch {
            deviceEngine.current = null;
            setOnDevice(false);
          }
        })();
      }
    } catch (recordingError) {
      live.current.active = false;
      if (clockRef.current) {
        clearInterval(clockRef.current);
        clockRef.current = null;
      }
      setPhase('idle');
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
      setError(friendlyError(recordingError, 'تعذر بدء التسجيل.'));
    }
  }

  /**
   * Hides or shows the whole page without recording anything.
   *
   * This exists so the hiding can be seen on its own: if the page does not go
   * blank when this is pressed, the page is not receiving the state at all, and
   * the fault is not in the recording.
   */
  function togglePageHidden(): void {
    const next = !pageHidden;
    setPageHidden(next);
    onWords(
      next
        ? { active: true, revealed: [], wrong: [] }
        : { active: false, revealed: [], wrong: [] },
    );
  }

  /** Hands the page the current state of every word in the scope. */
  function publishWords(): void {
    onWords({
      active: true,
      revealed: [...revealedRef.current],
      wrong: [...wrongRef.current],
    });
  }

  /**
   * Judges one stretch of heard words against the words that come next.
   *
   * A word that matches, or differs by a single letter, is revealed; a word
   * that came back different stays hidden and glows red. A wrong word is kept
   * on a retry list, so saying it again on its own fixes it without losing
   * anything already revealed.
   */
  function judgeHeard(text: string, final: boolean): void {
    if (!expectedWords || expectedWords.length === 0) {
      return;
    }
    const heard = splitTranscript(text);
    if (heard.length === 0) {
      return;
    }

    // A word that came back wrong can be fixed by saying it again on its own.
    if (final && wrongRef.current.size > 0) {
      const first = expectedWords.find((word) => word.wordId && wrongRef.current.has(word.wordId));
      if (first && first.wordId) {
        const said = normalizeWord(heard[0]);
        const wanted = normalizeWord(first.text);
        if (said === wanted || isCloseWord(wanted, said)) {
          revealedRef.current.add(first.wordId);
          wrongRef.current.delete(first.wordId);
          heard.shift();
        }
      }
    }
    if (heard.length === 0) {
      publishWords();
      return;
    }

    const chunk = alignChunk(
      expectedWords,
      cursorRef.current,
      heard,
      heard.length + LOOKAHEAD_WORDS,
      BACKTRACK_WORDS,
    );
    if (final) {
      const matched = chunk.marks.filter(
        (word) => word.status === 'ok' || word.status === 'close',
      ).length;
      // A finished phrase that matches nothing is a bad recording, not a bad
      // recitation: a cut or noisy fragment comes back as a confident sentence
      // nobody said. Marking him wrong for that is worse than staying quiet, so
      // the segment is dropped and the cursor stays where it was.
      if (matched === 0) {
        publishWords();
        return;
      }
      cursorRef.current = chunk.nextCursor;
    }
    const lastMark = chunk.marks.length - 1;
    chunk.marks.forEach((word, index) => {
      if (!word.wordId || word.status === 'extra') {
        return;
      }
      if (word.status === 'ok' || word.status === 'close') {
        revealedRef.current.add(word.wordId);
        wrongRef.current.delete(word.wordId);
        return;
      }
      if (word.status !== 'wrong' || !final) {
        return;
      }
      // A word already shown as correct stays correct: a later window hearing
      // the seam differently must not take back what he recited.
      if (revealedRef.current.has(word.wordId)) {
        return;
      }
      // The first and last words of a window sit on a cut, where hearing half a
      // word is normal. They stay hidden rather than glow; a later window that
      // hears the whole word settles it either way.
      if (index === 0 || index === lastMark) {
        return;
      }
      wrongRef.current.add(word.wordId);
    });
    publishWords();
  }

  // Closes a window early at a pause, when the device reports a level at all.
  //
  // This is an extra, never the mechanism: the timer above is what makes the
  // check live, because on the phone this was tested on no level ever arrived
  // and every window waited for the take to end. When the level does arrive, a
  // quiet stretch after speech closes the window sooner, which hands the
  // recogniser a whole word rather than half of one at the seam.
  useEffect(() => {
    if (phase !== 'recording' || !live.current.active || deviceEngine.current) {
      return;
    }
    const meter = recorderState.metering;
    if (typeof meter !== 'number') {
      return;
    }
    vad.current.meterSeen = true;
    const now = Date.now();
    if (meter > SPEECH_DB) {
      if (vad.current.speechStartedAt === 0) {
        vad.current.speechStartedAt = now;
      }
      vad.current.lastVoiceAt = now;
      vad.current.silentSince = 0;
    } else if (vad.current.speechStartedAt !== 0 && vad.current.silentSince === 0) {
      vad.current.silentSince = now;
    }
    const speechMs =
      vad.current.speechStartedAt === 0 ? 0 : vad.current.lastVoiceAt - vad.current.speechStartedAt;
    const quietMs = vad.current.silentSince === 0 ? 0 : now - vad.current.silentSince;
    const phraseEnded = speechMs >= MIN_SPEECH_MS && quietMs >= PAUSE_MS;
    if (phraseEnded) {
      void rotateSegment();
    }
    // rotateSegment reads the live refs, so the effect deliberately depends on
    // the meter alone; re-creating it on every render would restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, recorderState.metering, recorderState.durationMillis]);

  /**
   * Judges what the phone heard and paints it on the page.
   *
   * A draft only marks words that were actually heard, because the recogniser
   * rewrites its own text as it goes; a final moves the cursor forward.
   */
  function handleHeardText(text: string, final: boolean): void {
    judgeHeard(text, final);
  }


  /**
   * Closes the segment being recorded and moves it somewhere durable.
   *
   * The byte size is part of the answer, not a detail: on Android a stop that
   * fails is swallowed by expo-audio and comes back as a status without a url,
   * so the size of the file is the only honest way to tell whether a window
   * actually captured anything.
   */
  async function closeSegment(): Promise<{ uri: string; durationMs: number; bytes: number } | null> {
    const durationMs = recorderState.durationMillis;
    try {
      await recorder.stop();
    } catch (stopError) {
      // Keep going: the file may still hold what was recorded before the stop.
      console.warn('tasmi3: could not close the segment', stopError);
    }
    const uri = recorder.uri;
    if (!uri) {
      return null;
    }
    const directory = new Directory(Paths.document, RECORDINGS_DIRECTORY);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    const extension = RecordingPresets.HIGH_QUALITY.extension ?? '.m4a';
    const index = String(live.current.parts.length + 1).padStart(3, '0');
    const destination = new File(directory, `${live.current.base}-${index}${extension}`);
    try {
      await new File(uri).move(destination);
    } catch (moveError) {
      console.warn('tasmi3: could not keep the segment', moveError);
      return null;
    }
    return { uri: destination.uri, durationMs, bytes: destination.size ?? 0 };
  }

  /**
   * Closes one segment, starts the next, and checks what was just recited.
   *
   * A segment with no speech in it is never sent: silence and room noise are
   * what the recogniser answers with a confident sentence nobody said.
   */
  async function rotateSegment(): Promise<void> {
    if (!live.current.active || busyRef.current) {
      return;
    }
    busyRef.current = true;
    const spoke = vad.current.lastVoiceAt - vad.current.speechStartedAt >= MIN_SPEECH_MS;
    vad.current = { speechStartedAt: 0, lastVoiceAt: 0, silentSince: 0, meterSeen: vad.current.meterSeen };
    try {
      const segment = await closeSegment();
      if (segment) {
        live.current.parts.push(segment.uri);
        live.current.totalMs += segment.durationMs;
        setDiag((current) => ({ ...current, bytes: segment.bytes }));
        if (spoke && segment.bytes >= MIN_WINDOW_BYTES) {
          void checkSegment(segment.uri);
        }
      }
    } catch (rotationError) {
      // One bad window must not end the take: the next one is worth more.
      setError(friendlyError(rotationError, 'تعذر قراءة المقطع.'));
    } finally {
      // Whatever happened above, the microphone has to be recording again, or
      // the rest of the take is silence and nothing is ever checked.
      try {
        await recorder.prepareToRecordAsync();
        recorder.record();
      } catch (restartError) {
        live.current.active = false;
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
        setError(friendlyError(restartError, 'تعذر متابعة التسجيل.'));
      }
      busyRef.current = false;
    }
  }

  /**
   * Sends one closed segment to be transcribed and marks the words it covers.
   *
   * The words already marked are kept, and the next segment carries on from the
   * word the last one reached, so a mistake appears a few seconds after it is
   * recited instead of at the end of the take.
   */
  async function checkSegment(fileUri: string): Promise<void> {
    if (!TASMI3_ENABLED || !expectedWords || expectedWords.length === 0) {
      return;
    }
    // Windows arrive every couple of seconds and an answer takes about as long,
    // so a window that arrives while another is in flight waits its turn. It is
    // never dropped: dropping it loses words he actually recited, and the order
    // is what keeps the reader moving forward.
    pendingChecks.current.push(fileUri);
    if (checkingRef.current) {
      return;
    }
    checkingRef.current = true;
    try {
      while (pendingChecks.current.length > 0) {
        const next = pendingChecks.current.shift();
        if (!next) {
          continue;
        }
        setCheckState('running');
        try {
          const result = await transcribeRecording(next);
          setDiag({
            bytes: result.bytes,
            upload: result.status,
            words: splitTranscript(result.text).length,
          });
          judgeHeard(result.text, true);
          setCheckState('done');
        } catch (checkError) {
          const message =
            checkError instanceof Tasmi3Error
              ? checkError.message
              : friendlyError(checkError, 'تعذر تصحيح المقطع.');
          setDiag((current) => ({ ...current, upload: 'فشل' }));
          setCheckState('idle');
          setError(message);
        }
      }
    } finally {
      checkingRef.current = false;
    }
  }

  async function stopRecording(): Promise<void> {
    live.current.active = false;
    if (live.current.timer) {
      clearInterval(live.current.timer);
      live.current.timer = null;
    }
    // The clock stops the moment he presses, not when the recorder finishes.
    setPhase('stopping');
    if (deviceEngine.current) {
      await deviceEngine.current.stopListening().catch(() => undefined);
    }
    if (clockRef.current) {
      clearInterval(clockRef.current);
      clockRef.current = null;
    }
    setBusy(true);
    setError(null);
    try {
      const last = await closeSegment();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (last) {
        live.current.parts.push(last.uri);
        live.current.totalMs += last.durationMs;
      }
      const parts = live.current.parts;
      if (parts.length === 0) {
        throw new Error('تعذر إنشاء ملف التسجيل.');
      }
      await repository.createRecording({
        fileUri: parts[0],
        durationMs: live.current.totalMs,
      });
      await queryClient.invalidateQueries({ queryKey: ['recordings'] });
      onReveal();
      setExpanded(true);
      if (last) {
        void checkSegment(last.uri);
      }
    } catch (recordingError) {
      setError(friendlyError(recordingError, 'تعذر حفظ التسجيل.'));
    } finally {
      setBusy(false);
      setPhase('idle');
      setElapsedMs(0);
      setOnDevice(false);
    }
  }

  /**
   * Every segment of one take, in order. The first is the file the recording
   * row points at; the rest share its name and a running number.
   */
  function partsOf(recording: Recording): string[] {
    const match = /^(.*)-\d{3}\.[a-z0-9]+$/i.exec(recording.fileUri);
    if (!match) {
      return [recording.fileUri];
    }
    const directory = new Directory(Paths.document, RECORDINGS_DIRECTORY);
    if (!directory.exists) {
      return [recording.fileUri];
    }
    const folder = recording.fileUri.slice(0, recording.fileUri.lastIndexOf('/') + 1);
    const prefix = `${match[1]}-`;
    const parts = directory
      .list()
      .map((entry) => entry.uri)
      .filter((uri) => uri.startsWith(`${folder}${prefix}`))
      .sort();
    return parts.length > 0 ? parts : [recording.fileUri];
  }

  function togglePlayback(recording: Recording): void {
    if (playingId === recording.id) {
      if (playerStatus.playing) {
        player.pause();
      } else {
        // A take that already played to its end has to be wound back first.
        if (playerStatus.duration > 0 && playerStatus.currentTime >= playerStatus.duration - 0.05) {
          void player.seekTo(0);
        }
        player.play();
        // Listening to the take lets the learner compare with the page, so the
        // verses are revealed whenever playback starts.
        onReveal();
      }
      return;
    }
    const parts = partsOf(recording);
    playbackParts.current = { parts, index: 0 };
    player.replace({ uri: parts[0] });
    player.play();
    setPlayingId(recording.id);
    onReveal();
  }

  function seekBy(deltaSeconds: number): void {
    if (!currentRecording) return;
    const duration = playerStatus.duration > 0 ? playerStatus.duration : currentRecording.durationMs / 1000;
    const target = Math.max(0, Math.min(playerStatus.currentTime + deltaSeconds, duration));
    void player.seekTo(target);
  }

  function toggleTasmi3Button(): void {
    setExpanded((value) => !value);
  }

  async function removeRecording(recording: Recording): Promise<void> {
    setDeletingId(recording.id);
    setError(null);
    try {
      if (playingId === recording.id) {
        player.pause();
        setPlayingId(null);
      }
      await repository.deleteRecording(recording.id);
      for (const uri of partsOf(recording)) {
        const part = new File(uri);
        if (part.exists) {
          part.delete();
        }
      }
      await queryClient.invalidateQueries({ queryKey: ['recordings'] });
    } catch (deleteError) {
      setError(
        friendlyError(deleteError, 'تعذر حذف التسجيل.'),
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function exitTasmi3(): Promise<void> {
    setPageHidden(false);
    onWords({ active: false, revealed: [], wrong: [] });
    setCheckState('idle');
    cursorRef.current = 0;
    revealedRef.current = new Set();
    wrongRef.current = new Set();
    if (live.current.timer) {
      clearInterval(live.current.timer);
      live.current.timer = null;
    }
    live.current.active = false;
    if (clockRef.current) {
      clearInterval(clockRef.current);
      clockRef.current = null;
    }
    setPhase('idle');
    setElapsedMs(0);
    if (recorderState.isRecording) {
      await recorder.stop().catch(() => undefined);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }
    player.pause();
    setPlayingId(null);
    onExit();
  }

  // The button and the clock follow the panel's own phase, so a recorder that
  // is slow to stop can never leave the screen saying it is still recording.
  const recordingActive = phase !== 'idle';

  if (!visible) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents="box-none"
      {...panResponder.panHandlers}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setMeasuredSize({ width, height });
        }
      }}
      style={[
        styles.root,
        { bottom: insets.bottom + 24, transform: pan.getTranslateTransform() },
      ]}>
      {expanded && (
        <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: colors.text }]}>التسميع</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {describeScope(scope)}
              </Text>
            </View>
            <View style={[styles.headerIcon, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="mic" size={20} color={colors.primary} />
            </View>
          </View>

          <View style={[styles.notice, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="eye-off-outline" size={20} color={colors.primary} />
            <Text style={[styles.noticeText, { color: colors.text }]}>
              الآيات مخفية ببلور. اقرأها من حفظك ثم أوقف التسجيل للمراجعة.
            </Text>
          </View>

          <View
            style={[
              styles.recordRing,
              {
                borderColor: recordingActive ? 'rgba(198,40,40,0.32)' : 'rgba(201,151,60,0.38)',
              },
            ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={recordingActive ? 'إيقاف التسميع' : 'بدء التسميع'}
              disabled={busy || phase === 'starting'}
              onPress={() => void (recordingActive ? stopRecording() : startRecording())}
              style={({ pressed }) => [
                styles.recordButton,
                { backgroundColor: recordingActive ? '#C62828' : colors.primary },
                pressed && styles.pressed,
                busy && styles.disabled,
              ]}>
              {busy || phase === 'starting' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Ionicons name={recordingActive ? 'stop' : 'mic'} size={30} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
          <Text style={[styles.timer, { color: recordingActive ? '#C62828' : colors.textSecondary }]}>
            {phase === 'starting'
              ? 'بيجهز…'
              : phase === 'idle'
                ? 'اضغط لبدء التسميع'
                : formatRecordingDuration(elapsedMs)}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pageHidden ? 'إظهار الصفحة' : 'إخفاء الصفحة'}
            onPress={togglePageHidden}
            onLongPress={() => setDiagVisible((visible) => !visible)}
            style={({ pressed }) => [styles.hideToggle, pressed && styles.pressed]}>
            <Text style={[styles.hideToggleText, { color: colors.primary }]}>
              {pageHidden ? 'إظهار الصفحة' : 'إخفاء الصفحة'}
            </Text>
          </Pressable>

          {diagVisible && (
            <Text style={[styles.diagLine, { color: colors.textSecondary }]}>
              {`مقطع ${diag.bytes === null ? '—' : `${Math.round(diag.bytes / 1024)} كب`} · رفع ${diag.upload} · كلمات ${diag.words === null ? '—' : diag.words}`}
            </Text>
          )}

          {checkState !== 'idle' && (
            <Text style={[styles.checkLine, { color: colors.textSecondary }]}>
              {checkState === 'running' ? 'بيتصحح…' : 'التصحيح شغال'}
            </Text>
          )}

          {recordings.length > 0 && (
            <View style={styles.recordings}>
              <Text style={[styles.recordingsHeading, { color: colors.textSecondary }]}>
                آخر التسجيلات
              </Text>
              <ScrollView
                style={styles.recordingsList}
                contentContainerStyle={styles.recordingsListContent}
                showsVerticalScrollIndicator={false}>
                {recordings.map((recording) => {
                  const active = playingId === recording.id;
                  const playing = active && playerStatus.playing;
                  const durationSeconds =
                    active && playerStatus.duration > 0
                      ? playerStatus.duration
                      : recording.durationMs / 1000;
                  const positionSeconds = active
                    ? Math.min(playerStatus.currentTime, durationSeconds)
                    : 0;
                  return (
                    <View
                      key={recording.id}
                      style={[styles.recordingRow, { borderColor: colors.border }]}>
                      <View style={styles.recordingHead}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={playing ? 'إيقاف التسجيل مؤقتًا' : 'تشغيل التسجيل'}
                          onPress={() => togglePlayback(recording)}
                          style={({ pressed }) => [
                            styles.recordingPlay,
                            { backgroundColor: colors.primary },
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons
                            name={playing ? 'pause' : 'play'}
                            size={15}
                            color={colors.onPrimary}
                          />
                        </Pressable>
                        <Text
                          numberOfLines={1}
                          style={[styles.recordingStamp, { color: colors.text }]}>
                          {formatRecordingStamp(recording.createdAt)}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="حذف التسجيل"
                          disabled={deletingId === recording.id}
                          onPress={() => void removeRecording(recording)}
                          style={({ pressed }) => [
                            styles.recordingDelete,
                            { backgroundColor: colors.backgroundSelected },
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="trash-outline" size={14} color="#B24C4C" />
                        </Pressable>
                      </View>
                      <SeekBar
                        position={positionSeconds}
                        duration={durationSeconds}
                        enabled={active}
                        onSeek={(seconds) => void player.seekTo(Math.max(0, seconds))}
                      />
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="إنهاء وضع التسميع"
            onPress={() => void exitTasmi3()}
            style={[styles.exitButton, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="musical-notes-outline" size={17} color={colors.textSecondary} />
            <Text style={[styles.exitLabel, { color: colors.textSecondary }]}>
              العودة إلى التلاوة العادية
            </Text>
          </Pressable>
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View>
      )}
      {!expanded && currentRecording ? (
        <View
          style={[
            styles.collapsedBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="رجوع 5 ثوانٍ"
            hitSlop={6}
            onPress={() => seekBy(-5)}
            style={({ pressed }) => [styles.seekButton, pressed && styles.pressed]}>
            <Ionicons name="play-back" size={18} color={colors.text} />
            <Text style={[styles.seekBadge, { color: colors.textSecondary }]}>5</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPlayingCurrent ? 'إيقاف التسجيل مؤقتًا' : 'تشغيل التسجيل'}
            hitSlop={6}
            onPress={() => togglePlayback(currentRecording)}
            style={({ pressed }) => [
              styles.collapsedPlay,
              { backgroundColor: colors.primary },
              pressed && styles.pressed,
            ]}>
            <Ionicons
              name={isPlayingCurrent ? 'pause' : 'play'}
              size={20}
              color={colors.onPrimary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تقديم 5 ثوانٍ"
            hitSlop={6}
            onPress={() => seekBy(5)}
            style={({ pressed }) => [styles.seekButton, pressed && styles.pressed]}>
            <Ionicons name="play-forward" size={18} color={colors.text} />
            <Text style={[styles.seekBadge, { color: colors.textSecondary }]}>5</Text>
          </Pressable>
          <View style={[styles.collapsedDivider, { backgroundColor: colors.border }]} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="فتح أدوات التسميع"
            hitSlop={6}
            onPress={toggleTasmi3Button}
            style={({ pressed }) => [styles.expandButton, pressed && styles.pressed]}>
            <Ionicons name="chevron-up" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'تصغير أدوات التسميع' : 'فتح أدوات التسميع'}
          onPress={toggleTasmi3Button}
          style={({ pressed }) => [
            styles.floatingButton,
            expanded && styles.floatingButtonCompact,
            { backgroundColor: colors.primary, borderColor: colors.accent },
            pressed && styles.pressed,
          ]}>
          <Ionicons
            name={recordingActive ? 'stop' : expanded ? 'chevron-down' : 'mic'}
            size={22}
            color={colors.onPrimary}
          />
          {!expanded && !recordingActive && (
            <Text style={[styles.floatingLabel, { color: colors.onPrimary }]}>تسميع</Text>
          )}
          {recordingActive && <View style={styles.recordingDot} />}
        </Pressable>
      )}
    </Animated.View>
  );
}

function describeScope(scope: RecitationScope): string {
  if (scope.type === 'pageRange') {
    return scope.fromPage === scope.toPage
      ? `صفحة ${scope.fromPage}`
      : `صفحات ${scope.fromPage}–${scope.toPage}`;
  }
  if (scope.type === 'surah') return `سورة ${scope.surahNumber}`;
  if (scope.type === 'juz') return `الجزء ${scope.juzNumber}`;
  if (scope.type === 'ayah') return `الآية ${scope.surahNumber}:${scope.ayahNumber}`;
  return `الآيات ${scope.surahNumber}:${scope.fromAyah}–${scope.toAyah}`;
}

/**
 * Translates the floating control's measured size into translate limits so it
 * can never be dragged beyond the screen edges. The control is anchored at
 * `right: 18` and `bottom: insets.bottom + 24`, so positive translations move
 * it left/up and negative ones move it right/down.
 */
function computeBounds(
  screenWidth: number,
  screenHeight: number,
  elementWidth: number,
  elementHeight: number,
  bottomInset: number,
): { maxX: number; minX: number; maxY: number; minY: number } {
  const rightMargin = 18;
  const bottomMargin = bottomInset + 24;
  const maxX = rightMargin;
  const minX = -(screenWidth - rightMargin - elementWidth);
  const maxY = bottomMargin;
  const minY = -(screenHeight - bottomMargin - elementHeight);
  return { maxX, minX, maxY, minY };
}

const styles = StyleSheet.create({
  root: { position: 'absolute', right: 18, alignItems: 'flex-end', zIndex: 30, gap: 10 },
  panel: { width: 300, borderWidth: 1, borderRadius: 22, padding: 18, gap: 14, shadowColor: '#000', shadowOpacity: 0.24, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerText: { flex: 1 },
  headerIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '900', textAlign: 'right' },
  subtitle: { marginTop: 4, fontSize: 13, textAlign: 'right' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 12 },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 21, textAlign: 'right' },
  recordRing: { alignSelf: 'center', width: 96, height: 96, borderRadius: 48, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  recordButton: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  timer: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  recordings: { gap: 8 },
  recordingsHeading: { fontSize: 12, fontWeight: '800', textAlign: 'right' },
  recordingsList: { maxHeight: 236 },
  recordingsListContent: { gap: 10 },
  recordingRow: { gap: 8, borderWidth: 1, borderRadius: 14, padding: 10 },
  recordingHead: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8 },
  recordingPlay: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  recordingStamp: { flex: 1, fontSize: 12, fontWeight: '700', textAlign: 'right' },
  recordingDelete: { width: 26, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  exitButton: { minHeight: 40, borderRadius: 12, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  exitLabel: { fontSize: 12, fontWeight: '700' },
  checkLine: { fontSize: 11, fontWeight: '700', textAlign: 'center', opacity: 0.8 },
  hideToggle: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14 },
  hideToggleText: { fontSize: 12, fontWeight: '700' },
  diagLine: { fontSize: 11, textAlign: 'center', marginTop: 2, opacity: 0.85 },
  error: { color: '#C62828', fontSize: 13, textAlign: 'center' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.55 },
  floatingButton: { minWidth: 58, height: 58, paddingHorizontal: 20, borderRadius: 29, borderWidth: 2, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 9 },
  floatingButtonCompact: { width: 58, paddingHorizontal: 0 },
  floatingLabel: { fontSize: 15, fontWeight: '800' },
  recordingDot: { position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFCDD2' },
  collapsedBar: { flexDirection: 'row-reverse', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 999, borderWidth: 1, shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 9 },
  seekButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  seekBadge: { position: 'absolute', bottom: 4, fontSize: 9, fontWeight: '800' },
  collapsedPlay: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  collapsedDivider: { width: 1, height: 26, marginHorizontal: 2 },
  expandButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
