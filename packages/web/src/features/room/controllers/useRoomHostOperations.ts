/** Shared submission handling for room-wide seat operations; their actions declare the confirmations. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo } from 'react';

import type { DispatchOutcome } from '@/platform/realtime/types';

import type { RoomCommandSubmission } from './useRoomCommandSubmission';

interface UseRoomHostOperationsParams<TState extends BaseGameState<string>> {
  readonly clearSeats: () => Promise<DispatchOutcome<TState>>;
  readonly fillBots: () => Promise<DispatchOutcome<TState>>;
  readonly submitOperation: RoomCommandSubmission<TState>['submit'];
}

export interface RoomHostOperations {
  /** Submits under the host key's `actionKey` (buildClearSeatsAction hands it over). */
  readonly requestClearSeats: (actionKey: string) => void;
  /** Submits under the host key's `actionKey` (buildFillBotsAction hands it over). */
  readonly requestFillBots: (actionKey: string) => void;
}

export function useRoomHostOperations<TState extends BaseGameState<string>>({
  clearSeats,
  fillBots,
  submitOperation,
}: UseRoomHostOperationsParams<TState>): RoomHostOperations {
  // The actions declare their confirmations (buildClearSeatsAction, buildFillBotsAction); the
  // surface showing them has already asked by the time these run.
  const requestClearSeats = useCallback(
    (actionKey: string) => {
      void submitOperation('清空座位', clearSeats, { actionKey });
    },
    [clearSeats, submitOperation],
  );

  const requestFillBots = useCallback(
    (actionKey: string) => {
      void submitOperation('填充机器人', fillBots, { actionKey });
    },
    [fillBots, submitOperation],
  );

  return useMemo(
    () => ({ requestClearSeats, requestFillBots }),
    [requestClearSeats, requestFillBots],
  );
}
