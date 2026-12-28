/** Forehead decision outcomes, events and effects; no IO. */

import { commit, type Decision } from '../../../platform/engine';
import type { RoomHumanSeat } from '../../../platform/room/roster';
import type { RosterChange } from '../../../platform/room/seating';
import type { ForeheadCompletionPayload } from '../publicStats';
import type { ForeheadConfig, ForeheadMatch, ForeheadResult } from '../state/types';

/**
 * Stable English rejection codes (AU-48). The user-facing copy for each
 * code lives in the client presenter; engines never emit display text
 * as a reason.
 */
export const FOREHEAD_REASONS = {
  config: 'forehead_config_invalid',
  /** The room is no longer in the game or phase the command was meant for. */
  phase: 'forehead_phase_invalid',
  full: 'forehead_room_not_full',
  occupied: 'forehead_occupied_seat_out_of_range',
  /** The chosen packs cannot serve this table. */
  deck: 'forehead_deck_unavailable',
  /** The turn, or the step of it, the command was meant for is over. */
  turn: 'forehead_turn_stale',
  themesChanged: 'forehead_themes_changed',
  notYourTurn: 'forehead_not_your_turn',
  /** One reason for every refused card, so it never tells what kind of card it was. */
  card: 'forehead_card_unavailable',
  skipTarget: 'forehead_skip_target_changed',
  finished: 'forehead_already_finished',
  removeTarget: 'forehead_remove_target_changed',
  removeSelf: 'forehead_cannot_remove_self',
} as const;

export type ForeheadEvent =
  | {
      readonly type: 'forehead.seats.changed';
      readonly changes: readonly RosterChange<RoomHumanSeat>[];
    }
  | { readonly type: 'forehead.config.updated'; readonly config: ForeheadConfig }
  | {
      readonly type: 'forehead.game.started';
      readonly gameSequence: number;
      readonly match: ForeheadMatch;
    }
  /** The acting seat settled its question; one it asked is recorded, and its guess comes next. */
  | { readonly type: 'forehead.turn.askSettled'; readonly seat: number; readonly asked: boolean }
  | { readonly type: 'forehead.card.missed'; readonly seat: number; readonly cardId: string }
  | { readonly type: 'forehead.card.solved'; readonly seat: number }
  | {
      readonly type: 'forehead.marks.changed';
      readonly seat: number;
      readonly excludedIds: readonly string[];
    }
  /** Clears the live seat and ends the participant's access to the game. */
  | { readonly type: 'forehead.player.removed'; readonly seat: number }
  /** Opens the next turn at its question. */
  | { readonly type: 'forehead.turn.advanced'; readonly cursor: number; readonly lap: number }
  | { readonly type: 'forehead.game.ended'; readonly result: ForeheadResult }
  | { readonly type: 'forehead.game.returnedToLobby'; readonly endedWithoutSolver: boolean };

export interface ForeheadEffect {
  /** 终局结算：Worker 据此写历史、战绩与奖励。 */
  readonly type: 'forehead.game.completed';
  readonly payload: ForeheadCompletionPayload;
}

export type ForeheadDecision = Decision<ForeheadEvent, ForeheadEffect>;

/** Commits domain events and effects through the shared runtime. */
export function commitForehead(
  events: readonly ForeheadEvent[],
  effects: readonly ForeheadEffect[] = [],
): ForeheadDecision {
  return commit({ events, effects });
}
