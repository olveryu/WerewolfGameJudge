/** Competition ranking (1, 2, 2, 4) by score descending; ties keep their input order. */
export function rankByScore<TEntry>(
  entries: readonly TEntry[],
  score: (entry: TEntry) => number,
): readonly (TEntry & { readonly rank: number })[] {
  const sorted = entries.toSorted((a, b) => score(b) - score(a));
  let rank = 0;
  let previousScore: number | null = null;
  return sorted.map((entry, index) => {
    const entryScore = score(entry);
    if (previousScore === null || entryScore !== previousScore) rank = index + 1;
    previousScore = entryScore;
    return { ...entry, rank };
  });
}

/** Group score columns identically in the live ranking and the exported review. */
export function formatRankingNumber(value: number): string {
  return value.toLocaleString('zh-CN');
}

/** Points only: remaining cards and penalties retain the game's own units. */
export function formatRankingScore(value: number): string {
  return `${formatRankingNumber(value)} 分`;
}
