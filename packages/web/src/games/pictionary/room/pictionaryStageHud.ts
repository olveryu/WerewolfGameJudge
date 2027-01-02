import {
  getPictionaryRelayStepCount,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { createRelayStageHud } from '@/features/room/model/relayStageHud';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

/** Pictionary alternates text and drawing on the shared relay bar. */
export function createPictionaryStageHud(input: {
  readonly state: PictionaryState;
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}) {
  return createRelayStageHud(
    input,
    getPictionaryRelayStepCount(input.state.config.numberOfPlayers),
    {
      acting: '作答中',
      pending: '还没准备',
      done: '已准备',
    },
  );
}
