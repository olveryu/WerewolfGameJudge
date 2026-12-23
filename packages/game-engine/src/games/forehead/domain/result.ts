/** Terminal ranking: only solved seats rank, fewer 💩 first, ties share a rank. */

import type { ForeheadMatch, ForeheadResult, ForeheadResultRow } from '../state/types';
import { getForeheadPenalty, getForeheadSeatStatus } from './progress';

type Ranked = Pick<ForeheadResultRow, 'askCount' | 'wrongCount'>;

/** 1 + the number of solved seats with strictly fewer 💩 (1, 1, 3). */
export function rankForeheadPenalty(row: Ranked, solved: readonly Ranked[]): number {
  const total = getForeheadPenalty(row.askCount, row.wrongCount);
  return (
    1 +
    solved.filter((other) => getForeheadPenalty(other.askCount, other.wrongCount) < total).length
  );
}

/** Freezes the finished game's facts, in seat order. */
export function buildForeheadResult(match: ForeheadMatch, endedAt: number): ForeheadResult {
  const rows = match.players.map((player): ForeheadResultRow => ({
    seat: player.seat,
    userId: player.userId,
    profile: player.profile,
    cardId: player.answerId,
    askCount: player.askCount,
    wrongCount: player.wrongIds.length,
    solvedLap: player.solvedLap,
    hasSurrendered: player.hasSurrendered,
    isRemoved: player.isRemoved,
    rank: null,
  }));
  const solved = rows.filter((row) => getForeheadSeatStatus(row) === 'solved');
  return {
    themes: match.themes,
    startedAt: match.startedAt,
    endedAt,
    rows: rows.map((row) =>
      getForeheadSeatStatus(row) === 'solved'
        ? { ...row, rank: rankForeheadPenalty(row, solved) }
        : row,
    ),
  };
}

/** A game with a test seat at the start counts for nobody. */
export function isForeheadTestGame(
  participants: readonly { readonly userId: string | null }[],
): boolean {
  return participants.some((participant) => participant.userId === null);
}

/** Whether a finished formal game counts for this seat: it needs one accepted guess. */
export function isForeheadCountedRow(row: ForeheadResultRow): boolean {
  return row.wrongCount > 0 || row.solvedLap !== null;
}
