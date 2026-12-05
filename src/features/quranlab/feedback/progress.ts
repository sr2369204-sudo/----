/** يقدّر موضع الكلمة من فواصل الكلمات المستقرة فقط، من دون تقييم النطق. */
export function estimateWordProgress(
  tokensJson: string,
  settled: number,
  wordCount: number,
): number | null {
  if (!Number.isInteger(settled) || settled < 1 || !Number.isInteger(wordCount) || wordCount < 1) {
    return null;
  }

  let tokens: unknown;
  try {
    tokens = JSON.parse(tokensJson);
  } catch {
    return null;
  }
  if (!Array.isArray(tokens) || tokens.length === 0) {
    return null;
  }

  const stableCount = Math.min(settled, tokens.length);
  let wordIndex = 1;
  for (let index = 0; index < stableCount; index += 1) {
    const token = tokens[index];
    if (
      typeof token !== 'object' ||
      token === null ||
      !('id' in token) ||
      typeof token.id !== 'number' ||
      !Number.isInteger(token.id)
    ) {
      return null;
    }
    if (token.id === 1) {
      wordIndex += 1;
    }
  }

  return Math.min(wordIndex, wordCount);
}

/**
 * يقدّر موضع الكلمة من عدد الكلمات التي قسّمها النموذج نفسه في الأخذ كله حتى
 * الآن، وهو المكان الذي بلغه صوت القارئ في النص، لا حكمٌ على النطق.
 */
export function estimateWordProgressFromCount(
  decodedWordCount: number,
  wordCount: number,
): number | null {
  if (!Number.isInteger(decodedWordCount) || decodedWordCount < 1) {
    return null;
  }
  if (!Number.isInteger(wordCount) || wordCount < 1) {
    return null;
  }
  return Math.min(decodedWordCount, wordCount);
}

/**
 * Ends a take after the SDK reports that speech stopped and its word count has
 * reached the selected passage. This is only a completion signal, never a
 * judgement of whether the recitation matched the text.
 */
export function shouldFinishTakeAfterSpeech(
  speechEnded: boolean,
  settledWordCount: number,
  expectedWordCount: number,
): boolean {
  return (
    speechEnded &&
    Number.isInteger(settledWordCount) &&
    settledWordCount >= 0 &&
    Number.isInteger(expectedWordCount) &&
    expectedWordCount > 0 &&
    settledWordCount >= expectedWordCount
  );
}
