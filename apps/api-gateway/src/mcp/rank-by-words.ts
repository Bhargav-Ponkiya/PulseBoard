const MIN_SCORE = 0.4;

/** Distinct words, splitting camelCase and paths; placeholders such as <uuid> are ignored. */
function wordsOf(text: string): Set<string> {
  return new Set(
    text
      .replace(/<\w+>/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2),
  );
}

/** Ranks items by the share of the query's words they contain, keeping those with at least 40%. */
export function rankByWords<T>(
  query: string,
  items: T[],
  textOf: (item: T) => string,
): Array<{ item: T; score: number }> {
  const wanted = [...wordsOf(query)];
  if (wanted.length === 0) return [];
  return items
    .map((item) => {
      const words = wordsOf(textOf(item));
      const shared = wanted.filter((word) => words.has(word)).length;
      return { item, score: Math.round((shared / wanted.length) * 100) / 100 };
    })
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
}
