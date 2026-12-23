/** Coordinate config submission and navigation; games own validation and command construction. */

import { REASON_ROOM_AUTHORITY_LOST } from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type { NavigateFunction } from 'react-router';

import {
  type RoomCreationRequest,
  RoomCreationStorageError,
} from '@/features/room/model/RoomDirectory';
import {
  replaceWithCreatedRoom,
  returnToActiveRoom,
} from '@/features/room/navigation/roomFlowNavigation';
import { ApiError } from '@/platform/http/ApiError';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { showActionAlert } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { translateReasonCode } from '@/utils/errorUtils';
import { configLog } from '@/utils/logger';

import { useRoomCommandSubmission } from './useRoomCommandSubmission';
import { useRoomCreationController } from './useRoomCreationController';

interface RoomConfigSubmissionInput<TState extends BaseGameState<string>> {
  readonly params:
    { readonly mode: 'create' } | { readonly mode: 'edit'; readonly roomCode: string };
  readonly navigate: NavigateFunction;
  readonly getFailureMessage: (result: DispatchOutcome<TState>) => string;
  readonly createRequest: () => RoomCreationRequest;
  readonly updateConfig: () => Promise<DispatchOutcome<TState>>;
  readonly creationLabel: string;
  /** Leaves an edit for its room; without it the edit route returns to the room page. */
  readonly onLeaveEdit?: () => void;
}

/** Reuse creation and command controllers without changing game-owned submission contracts. */
export function useRoomConfigSubmission<TState extends BaseGameState<string>>(
  input: RoomConfigSubmissionInput<TState>,
) {
  const creation = useRoomCreationController();
  const submission = useRoomCommandSubmission(input.getFailureMessage);
  const returnToRoom = (roomCode: string) => {
    if (input.onLeaveEdit === undefined) returnToActiveRoom(input.navigate, roomCode);
    else input.onLeaveEdit();
  };
  /** Settles when the save or the creation does: the screen's submit key is busy until then. */
  const submit = async (): Promise<void> => {
    const { params } = input;
    if (params.mode === 'edit') {
      const success = await submission.submit('保存设置', input.updateConfig, { actionKey: null });
      if (success) returnToRoom(params.roomCode);
      return;
    }
    // A game-owned precondition (createRequest throws) rejects the press, not the creation.
    const request = input.createRequest();
    try {
      const record = await creation.createRoom(request);
      replaceWithCreatedRoom(input.navigate, record);
    } catch (error: unknown) {
      handleError(error, {
        label: error instanceof RoomCreationStorageError ? '建房记录存储' : input.creationLabel,
        logger: configLog,
        alertMessage: creationFailureMessage(error),
      });
    }
  };
  /**
   * The edit can no longer be saved (the room left the lobby, or this user is no longer its host):
   * staying on the form only fails again, so the alert's only key returns to the room.
   */
  const rejectStaleEdit = (message = '房间状态或权限已变化，请返回房间查看。') => {
    const { params } = input;
    if (params.mode !== 'edit') {
      throw new Error('[FAIL-FAST] Only a room edit can become stale');
    }
    showActionAlert('无法保存设置', message, {
      text: '返回房间',
      onPress: () => returnToRoom(params.roomCode),
    });
  };
  // The screen's key group (useKeyGroup) owns the in-flight state of `submit`.
  return { submit, rejectStaleEdit };
}

function creationFailureMessage(error: unknown): string {
  if (error instanceof RoomCreationStorageError) return error.message;
  if (
    error instanceof ApiError &&
    error.isHttp() &&
    error.status === 409 &&
    error.reason === REASON_ROOM_AUTHORITY_LOST
  ) {
    return translateReasonCode(error.reason);
  }
  return '创建失败，请重试';
}
