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
  answerDuplicate: 'drawbluff_answer_duplicate',
  optionInvalid: 'drawbluff_option_invalid',
  ownAnswer: 'drawbluff_own_answer',
  alreadyReacted: 'drawbluff_already_reacted',
  deadline: 'drawbluff_deadline_invalid',
  notHostRetrySettle: 'drawbluff_not_host_retry_settle',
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

/**
 * Effect 词汇：终局结算只是第一个成员。给游戏加定时/异步流程时，
 * 把本类型改成判别联合并追加成员（如舞台型的 `settle.due` 写
 * `| { readonly type: '...'; readonly payload: {...} }`）。消费方
 * （引擎测试、Worker schemas）一律按 `type` 窄化后读 payload，
 * 不许直取某个成员的字段——加第二个成员时它们不需要改。
 */
export type DrawbluffEffect =
  | {
      readonly type: 'drawbluff.words.deal';
      readonly payload: { readonly gameSequence: number; readonly round: number };
    }
  | {
      /** Reveals the votes once the settle countdown the last vote armed expires. */
      readonly type: 'drawbluff.settle.due';
      readonly payload: {
        readonly gameSequence: number;
        readonly round: number;
        readonly deadlineAt: number;
      };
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
