export type QuranLabWordReview = {
  index: number;
  flagged: boolean;
  /**
   * What the take can say about the word: heard and matched, to look at, or
   * neither — a word the place walked over and never really heard. Green is a
   * claim, so only a word the model actually heard earns it.
   */
  state?: 'ok' | 'wrong' | 'plain';
  reasons: string[];
  /** The word as the mushaf has it, in the model's letters. */
  expected?: string;
  /** What the model heard him say for it, in the same letters. */
  heard?: string;
  /** How many sounds the word has, and how many of them the model spent on it. */
  expectedCount?: number;
  heardCount?: number;
  /** JSON for the tap card: the word's letters and what was heard for them, in order. */
  detail?: string;
};
