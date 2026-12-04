/** Shared submission handling for room-wide seat operations; their actions declare the confirmations. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo } from 'react';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { DispatchOutcome } from '@/platform/realtime/types';

import type { RoomCommandSubmission } from './useRoomCommandSubmission';

interface UseRoomHostOperationsParams<TState extends BaseGameState<string>> {
  readonly clearSeats: () => Promise<DispatchOutcome<TState>>;
  readonly fillBots: () => Promise<DispatchOutcome<TState>>;
  readonly submitOperation: RoomCommandSubmission<TState>['submit'];
}

export interface RoomHostOperations {
  readonly requestClearSeats: () => void;
  readonly requestFillBots: () => void;
}

export function useRoomHostOperations<TState extends BaseGameState<string>>({
  clearSeats,
  fillBots,
  submitOperation,
}: UseRoomHostOperationsParams<TState>): RoomHostOperations {
  // The actions declare their confirmations (buildClearSeatsAction, buildFillBotsAction); the
  // surface showing them has already asked by the time these run.
  const requestClearSeats = useCallback(() => {
    void submitOperation('清空座位', clearSeats, { actionKey: HOST_ACTION_KEYS.clearSeats });
  }, [clearSeats, submitOperation]);

  const requestFillBots = useCallback(() => {
    void submitOperation('填充机器人', fillBots, { actionKey: HOST_ACTION_KEYS.fillBots });
  }, [fillBots, submitOperation]);

  return useMemo(
    () => ({ requestClearSeats, requestFillBots }),
    [requestClearSeats, requestFillBots],
  );
}
