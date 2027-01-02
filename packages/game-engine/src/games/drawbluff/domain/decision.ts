/** Drawbluff decision outcomes and permission gates; no IO. */

import { commit, type Decision } from '../../../platform/engine';
import { type RosterChange } from '../../../platform/room/seating';
import type { DrawbluffCompletionPayload } from '../publicStats';
import type { DrawbluffHumanSeat, DrawbluffState } from '../state/types';
import type { DrawbluffMatch } from './match';

/**
 * Stable English rejection codes (AU-48). The user-facing copy for each
 * code lives in the client presenter; engines never emit display text
 * as a reason.
 */
export const DRAWBLUFF_REASONS = {
  config: 'drawbluff_config_invalid',
  phase: 'drawbluff_phase_invalid',
  deadline: 'drawbluff_deadline',
  notHostStart: 'drawbluff_not_host_start',
  notHostRestart: 'drawbluff_not_host_restart',
  full: 'drawbluff_room_not_full',
  occupied: 'drawbluff_occupied_seat_out_of_range',
  stale: 'drawbluff_stale',
  notParticipant: 'drawbluff_not_participant',
  notGuesser: 'drawbluff_not_guesser',
  alreadySubmitted: 'drawbluff_already_submitted',
  answerEmpty: 'drawbluff_answer_empty',
  answerTooLong: 'drawbluff_answer_too_long',
  optionInvalid: 'drawbluff_option_invalid',
  ownAnswer: 'drawbluff_own_answer',
  alreadyReacted: 'drawbluff_already_reacted',
} as const;

export type DrawbluffEvent =
  | {
      readonly type: 'drawbluff.seats.changed';
      readonly changes: readonly RosterChange<DrawbluffHumanSeat>[];
    }
  | { readonly type: 'drawbluff.config.updated'; readonly config: DrawbluffState['config'] }
  | {
      readonly type: 'drawbluff.game.started';
      readonly deadlineAt: number | null;
      readonly gameSequence: number;
      readonly match: DrawbluffMatch;
    }
  | { readonly type: 'drawbluff.game.updated'; readonly match: DrawbluffMatch }
  | { readonly type: 'drawbluff.game.ended'; readonly match: DrawbluffMatch }
  | { readonly type: 'drawbluff.game.returnedToLobby' };

export type DrawbluffEffect =
  | {
      readonly type: 'drawbluff.settle.due';
      readonly payload: {
        readonly gameSequence: number;
        readonly phase: 'wordSelect' | 'drawing' | 'writing' | 'voting';
        readonly stepIndex: number;
        readonly round: number;
        readonly deadlineAt: number;
      };
    }
  | {
      readonly type: 'drawbluff.drawing.discard';
      readonly payload: { readonly objectKey: string };
    }
  | {
      readonly type: 'drawbluff.words.deal';
      readonly payload: { readonly gameSequence: number; readonly round: number };
    }
  | {
      readonly type: 'drawbluff.word.recordSeen';
      readonly payload: {
        readonly gameSequence: number;
        readonly round: number;
        readonly pictureIndex: number;
        readonly word: string;
        readonly participantUserIds: readonly string[];
      };
    }
  | {
      readonly type: 'drawbluff.game.completed';
      readonly payload:
        | DrawbluffCompletionPayload
        | {
            readonly roundId: string;
            readonly completedAt: number;
            readonly participantUserIds: readonly string[];
          };
    };

export type DrawbluffDecision = Decision<DrawbluffEvent, DrawbluffEffect>;

/** Commits domain events and effects through the shared runtime. */
export function commitDrawbluff(
  events: readonly DrawbluffEvent[],
  effects: readonly DrawbluffEffect[] = [],
): DrawbluffDecision {
  return commit({ events, effects });
}
