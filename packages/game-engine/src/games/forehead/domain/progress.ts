/** Seat status and penalty, derived from one seat's recorded progress. */

import type { ForeheadProgress } from '../state/types';

export type ForeheadSeatStatus = 'active' | 'solved' | 'exited';

/** A solved seat stays solved after a removal. */
export function getForeheadSeatStatus(progress: ForeheadProgress): ForeheadSeatStatus {
  if (progress.solvedLap !== null) return 'solved';
  return progress.isRemoved ? 'exited' : 'active';
}

/** The penalty total: one per question asked, one more per rejected guess. */
export function getForeheadPenalty(askCount: number, wrongCount: number): number {
  return askCount + wrongCount;
}
