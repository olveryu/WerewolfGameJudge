/** The frozen result as the results page and the review both read it; ranks come from the engine. */

import {
  type ForeheadResult,
  type ForeheadResultRow,
  getForeheadCard,
  getForeheadPenalty,
  getForeheadSeatStatus,
  isForeheadCountedRow,
  isForeheadTestGame,
} from '@game-judge/game-engine/games/forehead/public';
import { getBotDisplayName } from '@game-judge/game-engine/platform/room/getBotDisplayName';

import type { CardRankingRow } from '@/features/room/components/RoomRanking';

import { getForeheadCardArt } from './cardArt';

/** The public result has no viewer-specific markers. */
export function foreheadRanking(result: ForeheadResultModel): readonly CardRankingRow[] {
  return [...result.ranked, ...result.unranked].map((seat) => ({
    seat: seat.row.seat,
    rank: seat.row.rank,
    displayName: seat.displayName,
    card: seat.cardName,
    artwork: getForeheadCardArt(seat.row.cardId),
    ...(seat.row.rank !== null && seat.row.isRemoved ? { tag: '已退出' } : {}),
    detail: describeForeheadCost(seat.row),
    penalty: seat.penalty,
  }));
}

export interface ForeheadResultSeat {
  readonly row: ForeheadResultRow;
  readonly displayName: string;
  readonly cardName: string;
  readonly penalty: number;
  /** Why a seat has no rank; null for a ranked seat. */
  readonly unrankedReason: '退出' | null;
}

export type ForeheadRankedSeat = ForeheadResultSeat & { readonly rank: number };

export interface ForeheadResultModel {
  readonly isTest: boolean;
  /** Every seat, by seat number. */
  readonly seats: readonly ForeheadResultSeat[];
  /** The ranked seats, by rank and then seat number. */
  readonly ranked: readonly ForeheadRankedSeat[];
  readonly champions: readonly ForeheadRankedSeat[];
  readonly unranked: readonly ForeheadResultSeat[];
}

function unrankedReason(row: ForeheadResultRow): ForeheadResultSeat['unrankedReason'] {
  switch (getForeheadSeatStatus(row)) {
    case 'solved':
      return null;
    case 'exited':
      return '退出';
    case 'active':
      throw new Error(`[FAIL-FAST] Forehead seat ${row.seat} is still guessing in a result`);
  }
}

export function toForeheadResultModel(result: ForeheadResult): ForeheadResultModel {
  const seats = result.rows.map((row): ForeheadResultSeat => ({
    row,
    displayName: row.profile?.displayName ?? getBotDisplayName(row.seat),
    cardName: getForeheadCard(row.cardId).name,
    penalty: getForeheadPenalty(row.askCount, row.wrongCount),
    unrankedReason: unrankedReason(row),
  }));
  const ranked = seats
    .flatMap((seat): ForeheadRankedSeat[] =>
      seat.row.rank === null ? [] : [{ ...seat, rank: seat.row.rank }],
    )
    .toSorted((a, b) => a.rank - b.rank || a.row.seat - b.row.seat);
  const champions = ranked.filter((seat) => seat.rank === 1);
  if (champions.length === 0) throw new Error('[FAIL-FAST] A Forehead result has no champion');
  return {
    isTest: isForeheadTestGame(result.rows),
    seats,
    ranked,
    champions,
    unranked: seats.filter((seat) => seat.row.rank === null),
  };
}

/** Whether this finished game can add to the player's record. Account eligibility is separate. */
export function countsForForeheadStats(result: ForeheadResult, userId: string): boolean {
  const row = result.rows.find((entry) => entry.userId === userId);
  return row !== undefined && !isForeheadTestGame(result.rows) && isForeheadCountedRow(row);
}

/** 「提问 2 · 猜错 1」 */
export function describeForeheadCost(row: ForeheadResultRow): string {
  return `提问 ${row.askCount} · 猜错 ${row.wrongCount}`;
}
