/** Seat status and penalty, derived from one seat's recorded progress. */

import type { ForeheadProgress } from '../state/types';

export const FOREHEAD_SEAT_STATUSES = ['active', 'solved', 'exited'] as const;
export type ForeheadSeatStatus = (typeof FOREHEAD_SEAT_STATUSES)[number];

/** A solved seat stays solved after a removal. */
export function getForeheadSeatStatus(progress: ForeheadProgress): ForeheadSeatStatus {
  if (progress.solvedLap !== null) return 'solved';
  return progress.isRemoved ? 'exited' : 'active';
}

/** The 🍅 total: one per question asked, one more per rejected guess. */
export function getForeheadPenalty(askCount: number, wrongCount: number): number {
  return askCount + wrongCount;
}
