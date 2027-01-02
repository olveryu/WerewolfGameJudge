import type { StoryRelayState } from '@game-judge/game-engine/games/storyrelay/public';

import { createRelayStageHud } from '@/features/room/model/relayStageHud';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

/** Story relay uses one writing task per participant in each step. */
export function createStoryRelayStageHud(input: {
  readonly state: StoryRelayState;
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}) {
  return createRelayStageHud(input, input.state.config.numberOfPlayers, {
    acting: '写作中',
    pending: '还在写',
    done: '已准备',
  });
}
