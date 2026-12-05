/**
 * reportReviewAcknowledgement — classifies the server decision on a review acknowledgement.
 *
 * The acknowledgement travels the durable channel (`ReadyRoomSession.acknowledge`), so it
 * settles only with a decision or `cancelled`; there is no "transport failed, retry" state for
 * the player. Each rejection reason the engine can return (`resolveReviewCompletion`) is
 * classified explicitly: a stale round is expected, an eligibility disagreement is drift between
 * the client's `hasPendingReview` and the engine (reported, never shown), and an actor the
 * client never sends is a programming error.
 */

import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_GAME_IN_PROGRESS,
  REASON_REVIEW_IDENTITY_MISMATCH,
  REASON_USER_ACTOR_REQUIRED,
} from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { DispatchOutcome } from '@/platform/realtime/types';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { getRoomCommandFailureReason, isSuccessfulRoomCommand } from '../link/roomCommandResult';

export const REVIEW_ACKNOWLEDGEMENT_LABEL = '确认复盘';

export interface ReviewAcknowledgementContext {
  readonly roomCode: string;
  readonly roundKey: string;
  readonly commandType: string;
}

/** A rejection the client cannot explain: its pending-review rule and the engine disagree. */
export class ReviewAcknowledgementRejectedError extends Error {
  constructor(
    readonly reason: string,
    readonly commandType: string,
  ) {
    super(`Review acknowledgement ${commandType} rejected: ${reason}`);
    this.name = 'ReviewAcknowledgementRejectedError';
  }
}

export function reportReviewAcknowledgement<TState extends BaseGameState<string>>(
  outcome: DispatchOutcome<TState>,
  context: ReviewAcknowledgementContext,
): void {
  switch (outcome.kind) {
    case 'committed':
    case 'rejected':
      break;
    case 'cancelled':
      // The intent stays persisted; the next link epoch replays it.
      roomScreenLog.info('review acknowledgement cancelled with its link epoch', {
        ...context,
        commandId: outcome.commandId,
      });
      return;
    case 'unavailable':
    case 'undelivered':
      throw new Error(
        `[FAIL-FAST] Durable review acknowledgement settled as ${outcome.kind}: ${context.commandType}`,
      );
  }
  if (isSuccessfulRoomCommand(outcome)) return;
  const reason = getRoomCommandFailureReason(outcome);
  const details = { ...context, commandId: outcome.commandId, reason };
  switch (reason) {
    case REASON_GAME_IN_PROGRESS:
    case REASON_REVIEW_IDENTITY_MISMATCH:
      // The host moved on to the next game before the acknowledgement landed.
      roomScreenLog.info('review acknowledgement outdated by the next game', details);
      return;
    case REASON_CONTROLLED_SEAT_NOT_ALLOWED:
    case REASON_USER_ACTOR_REQUIRED:
      throw new Error(
        `[FAIL-FAST] Review acknowledgement sent with an actor it never uses: ${context.commandType} ${reason}`,
      );
    default:
      // REASON_REVIEW_NOT_ELIGIBLE, or any reason the engine never returns for this command.
      roomScreenLog.info('review acknowledgement rejected', details);
      handleError(new ReviewAcknowledgementRejectedError(reason, context.commandType), {
        label: REVIEW_ACKNOWLEDGEMENT_LABEL,
        logger: roomScreenLog,
        feedback: false,
      });
  }
}
