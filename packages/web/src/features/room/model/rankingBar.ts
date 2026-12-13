/** A bar in [0, 1]: `base` is the earlier part, `gain` the part this round added (drawn green). */
export interface RoomRankingBar {
  readonly base: number;
  readonly gain: number;
}

/**
 * A score bar against the leader: the earlier total and this round's gain, as fractions of the
 * leader's total. Nobody has scored yet (leader 0) → an empty bar: zero is the score, not a gap.
 */
export function toRankingScoreBar({
  total,
  gain,
  leader,
}: {
  readonly total: number;
  readonly gain: number;
  readonly leader: number;
}): RoomRankingBar {
  if (gain < 0 || total < 0 || gain > total || total > leader) {
    throw new Error(`[FAIL-FAST] ranking(bar): total ${total} gain ${gain} leader ${leader}`);
  }
  if (leader === 0) return { base: 0, gain: 0 };
  return { base: (total - gain) / leader, gain: gain / leader };
}
