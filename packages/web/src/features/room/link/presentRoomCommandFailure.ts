/** The one place a failed room command is shown to the user. */

import { REASON_NO_STATE } from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import { LEAVE_GONE_ROOM_ACTION } from '@/features/room/navigation/roomFlowNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { showActionAlert, showErrorToast } from '@/utils/alertPresets';
import { ROOM_CHASSIS_REASON_MESSAGES } from '@/utils/roomChassisReasonMessages';

import { getRoomCommandFailureReason } from './roomCommandResult';

/** True when the server no longer has the room (`no_state`): nothing in it can succeed again. */
export function isRoomGoneFailure<TState extends BaseGameState<string>>(
  result: DispatchOutcome<TState>,
): boolean {
  return getRoomCommandFailureReason(result) === REASON_NO_STATE;
}

/**
 * Shows a failed room command: titled `title` with `message` under it. A room the server no longer
 * has is the one failure the user must act on, an alert whose only key leaves for Home; any other
 * failure leaves the room as it was, so it is an error toast and the action can be retried.
 */
export function presentRoomCommandFailure<TState extends BaseGameState<string>>(
  title: string,
  result: DispatchOutcome<TState>,
  message: string,
): void {
  if (isRoomGoneFailure(result)) {
    showActionAlert(title, message, LEAVE_GONE_ROOM_ACTION);
    return;
  }
  showErrorToast(title, message);
}

/**
 * Thrown by a multi-command pipeline (automatic submissions) whose command found the room gone, so
 * its one catch can tell the leave-for-Home failure from a retryable one.
 */
export class RoomGoneError extends Error {
  constructor(label: string) {
    super(`${label} was rejected: ${REASON_NO_STATE}`);
    this.name = 'RoomGoneError';
  }
}

/** The leave-for-Home alert of a pipeline that caught {@link RoomGoneError}. */
export function presentRoomGone(title: string): void {
  showActionAlert(title, ROOM_CHASSIS_REASON_MESSAGES[REASON_NO_STATE]!, LEAVE_GONE_ROOM_ACTION);
}
