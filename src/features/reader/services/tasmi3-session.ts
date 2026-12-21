/**
 * The simple memorisation take: blur the page, record his own voice, then
 * reveal the page so he can listen back and correct himself. No model, no
 * judgement — the phase only decides whether the page is blurred and whether
 * the microphone may be open.
 */
export type Tasmi3Phase = 'idle' | 'recording' | 'reviewing';

export type Tasmi3Event =
  | 'start'
  | 'stop'
  | 'cancel'
  | 'background'
  | 'exit';

export function tasmi3Transition(phase: Tasmi3Phase, event: Tasmi3Event): Tasmi3Phase {
  switch (event) {
    case 'start':
      return phase === 'recording' ? phase : 'recording';
    case 'stop':
      return phase === 'recording' ? 'reviewing' : phase;
    case 'cancel':
      return phase === 'recording' ? 'idle' : phase;
    case 'background':
      // Leaving the app mid-take ends the take like a stop: the recording is
      // kept, the page is revealed, and the microphone never stays open.
      return phase === 'recording' ? 'reviewing' : phase;
    case 'exit':
      return 'idle';
  }
}

/** The page is blurred exactly while he is recording. */
export function tasmi3Blurred(phase: Tasmi3Phase): boolean {
  return phase === 'recording';
}
