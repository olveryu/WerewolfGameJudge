/**
 * The one classification of a failed room command: how the user is told. Decided by the protocol
 * fact that produced the failure, never by its copy:
 *
 * - `notice`: the server answered and turned the action down by a rule (seat taken, not the host,
 *   wrong phase); nothing broke, the user picks another action. Game decision reasons are this by
 *   protocol definition: a game module's `decide` rejecting is its rules answering.
 * - `error`: the action did not get a rule answer (network, timeout, server error, rate limit, the
 *   link ending) or a platform guard reports a fault (command id conflict, actor kind, pending
 *   effects). Shown red so the user retries.
 * - `roomGone`: the server no longer has the room; the only way on is to leave for Home.
 */

import {
  isPlatformRoomReason,
  type PlatformRoomReason,
  REASON_COMMAND_ID_CONFLICT,
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_GAME_IN_PROGRESS,
  REASON_INVALID_SEAT,
  REASON_NO_STATE,
  REASON_NOT_AUTHENTICATED,
  REASON_NOT_HOST,
  REASON_NOT_SEATED,
  REASON_REVIEW_IDENTITY_MISMATCH,
  REASON_REVIEW_NOT_ELIGIBLE,
  REASON_ROOM_EFFECTS_PENDING,
  REASON_ROOM_INITIALIZATION_CONFLICT,
  REASON_ROOM_INSTANCE_MISMATCH,
  REASON_SEAT_EMPTY,
  REASON_SEAT_TAKEN,
  REASON_SYSTEM_ACTOR_REQUIRED,
  REASON_USER_ACTOR_REQUIRED,
} from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { DispatchOutcome } from '@/platform/realtime/types';

export type RoomCommandFailureTone = 'notice' | 'error' | 'roomGone';

/** Every platform reason, classified; a new platform code that is not listed fails to compile. */
export const PLATFORM_REASON_TONE = {
  [REASON_NOT_AUTHENTICATED]: 'error',
  [REASON_NO_STATE]: 'roomGone',
  [REASON_INVALID_SEAT]: 'notice',
  [REASON_SEAT_TAKEN]: 'notice',
  [REASON_GAME_IN_PROGRESS]: 'notice',
  [REASON_REVIEW_IDENTITY_MISMATCH]: 'notice',
  [REASON_REVIEW_NOT_ELIGIBLE]: 'notice',
  [REASON_NOT_SEATED]: 'notice',
  [REASON_NOT_HOST]: 'notice',
  [REASON_SEAT_EMPTY]: 'notice',
  [REASON_USER_ACTOR_REQUIRED]: 'error',
  [REASON_SYSTEM_ACTOR_REQUIRED]: 'error',
  [REASON_CONTROLLED_SEAT_NOT_ALLOWED]: 'notice',
  [REASON_CONTROLLED_SEAT_NOT_BOT]: 'notice',
  [REASON_COMMAND_ID_CONFLICT]: 'error',
  [REASON_ROOM_INITIALIZATION_CONFLICT]: 'error',
  [REASON_ROOM_EFFECTS_PENDING]: 'error',
  [REASON_ROOM_INSTANCE_MISMATCH]: 'error',
} as const satisfies Record<PlatformRoomReason, RoomCommandFailureTone>;

function classifyDecisionReason(reason: string): RoomCommandFailureTone {
  return isPlatformRoomReason(reason) ? PLATFORM_REASON_TONE[reason] : 'notice';
}

/** How a non-successful room command is presented. */
export function classifyRoomCommandFailure<TState extends BaseGameState<string>>(
  result: DispatchOutcome<TState>,
): RoomCommandFailureTone {
  switch (result.kind) {
    case 'committed':
      if (result.outcome.kind === 'domainRejected') {
        return classifyDecisionReason(result.outcome.reason);
      }
      throw new Error('[FAIL-FAST] Successful room command has no failure tone');
    case 'rejected':
      return classifyDecisionReason(result.reason);
    case 'unavailable':
      return 'roomGone';
    case 'undelivered':
    case 'cancelled':
      return 'error';
    default: {
      const unhandled: never = result;
      throw new Error(
        `[FAIL-FAST] Unclassified room command outcome: ${JSON.stringify(unhandled)}`,
      );
    }
  }
}
