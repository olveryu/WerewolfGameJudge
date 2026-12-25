/** Seat status and penalty, derived from one seat's recorded progress. */

import type { ForeheadProgress } from '../state/types';

export type ForeheadSeatStatus = 'active' | 'solved' | 'surrendered' | 'exited';

/** A solved seat stays solved after a removal; a removal outranks an earlier surrender. */
export function getForeheadSeatStatus(progress: ForeheadProgress): ForeheadSeatStatus {
  if (progress.solvedLap !== null) return 'solved';
  if (progress.isRemoved) return 'exited';
  return progress.hasSurrendered ? 'surrendered' : 'active';
}

/** The 💩 total: one per turn begun, one more per rejected guess. */
export function getForeheadPenalty(askCount: number, wrongCount: number): number {
  return askCount + wrongCount;
}
