/**
 * Forehead display model built from allowed fields.
 *
 * A viewer who is still guessing gets the 24
 * cards without any mark on their own one; seats of other players carry only public progress.
 */

import { type ForeheadTheme } from '../domain/cards';
import { type ForeheadSeatStatus } from '../domain/progress';
import { type ForeheadResult, type ForeheadRoomBase, type ForeheadTurnStep } from './types';

/** One participant as everyone sees it. */
export interface ForeheadBoardSeat {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
  readonly status: ForeheadSeatStatus;
  readonly isRemoved: boolean;
  /** The penalty so far: questions asked and rejected guesses together. */
  readonly penalty: number;
  /**
   * Cards the seat has put aside, crossed out by hand or guessed wrong. Only the count is public;
   * which cards they are is never on the board.
   */
  readonly ruledOutCount: number;
}

export interface ForeheadBoard {
  readonly themes: readonly ForeheadTheme[];
  readonly lap: number;
  readonly turnSequence: number;
  readonly currentSeat: number;
  /** Where the acting seat stands in its turn. */
  readonly step: ForeheadTurnStep;
  readonly seats: readonly ForeheadBoardSeat[];
}

export interface ForeheadIdentity {
  readonly seat: number;
  readonly cardId: string;
}

/** The cards of one seat the viewer may act for, and everyone else's identity. */
interface ForeheadSeatCards {
  readonly seat: number;
  readonly candidateIds: readonly string[];
  readonly wrongIds: readonly string[];
  /** The cards the seat crossed out for itself. */
  readonly excludedIds: readonly string[];
  readonly others: readonly ForeheadIdentity[];
}

/**
 * The private part of one seat the viewer may act for. Once solved, the cards it guessed from
 * stay on screen as it left them while it helps the others; no guess is left.
 */
export type ForeheadSeatPanel =
  | (ForeheadSeatCards & { readonly kind: 'active' })
  | (ForeheadSeatCards & { readonly kind: 'solved'; readonly cardId: string });

/** What the viewer's own account may see: a seat panel, or public progress only. */
export type ForeheadSelfView =
  { readonly kind: 'spectator' } | { readonly kind: 'removed' } | ForeheadSeatPanel;

export type ForeheadViewPhase =
  | { readonly kind: 'lobby'; readonly endedWithoutSolver: boolean }
  | {
      readonly kind: 'playing';
      readonly board: ForeheadBoard;
      readonly self: ForeheadSelfView;
      /** The host's test seats, by seat; empty for everyone else and in every human-only game. */
      readonly controlled: readonly ForeheadSeatPanel[];
    }
  | { readonly kind: 'ended'; readonly result: ForeheadResult };

export interface ForeheadView extends ForeheadRoomBase {
  readonly phase: ForeheadViewPhase;
}
