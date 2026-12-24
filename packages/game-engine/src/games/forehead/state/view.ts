/**
 * Forehead display model built from allowed fields.
 *
 * A viewer who is still guessing gets the 24
 * cards without any mark on their own one; seats of other players carry only public progress.
 */

import { type ForeheadTheme } from '../domain/cards';
import { type ForeheadSeatStatus } from '../domain/progress';
import { type ForeheadResult, type ForeheadRoomBase } from './types';

/** One participant as everyone sees it. */
export interface ForeheadBoardSeat {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
  readonly status: ForeheadSeatStatus;
  readonly isRemoved: boolean;
  /** 💩 so far. The lap tells how many are misses; which cards were missed is never on the board. */
  readonly penalty: number;
}

export interface ForeheadBoard {
  readonly themes: readonly ForeheadTheme[];
  readonly isTest: boolean;
  readonly lap: number;
  readonly turnSequence: number;
  readonly currentSeat: number;
  readonly seats: readonly ForeheadBoardSeat[];
}

export interface ForeheadIdentity {
  readonly seat: number;
  readonly cardId: string;
}

/** The private part of one seat the viewer may act for. */
export type ForeheadSeatPanel =
  | {
      readonly kind: 'active';
      readonly seat: number;
      readonly candidateIds: readonly string[];
      readonly wrongIds: readonly string[];
      readonly others: readonly ForeheadIdentity[];
    }
  | {
      readonly kind: 'solved';
      readonly seat: number;
      readonly cardId: string;
      /** The cards it guessed from stay on screen while it helps the others; no guess is left. */
      readonly candidateIds: readonly string[];
      readonly wrongIds: readonly string[];
      readonly others: readonly ForeheadIdentity[];
    }
  | {
      readonly kind: 'surrendered';
      readonly seat: number;
      readonly others: readonly ForeheadIdentity[];
    };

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
