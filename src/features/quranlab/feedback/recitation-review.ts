export type QuranLabWordReview = {
  index: number;
  flagged: boolean;
  reasons: string[];
  /** The word as the mushaf has it, in the model's letters. */
  expected?: string;
  /** What the model heard him say for it, in the same letters. */
  heard?: string;
};
