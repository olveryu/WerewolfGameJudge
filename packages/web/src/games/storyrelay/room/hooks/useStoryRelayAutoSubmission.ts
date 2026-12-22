import type { StoryRelayState } from '@game-judge/game-engine/games/storyrelay/public';

import { useRelayCollection } from '@/features/room/controllers/useRelayCollection';
import type { StoryRelayRoomSession } from '@/games/storyrelay/model/StoryRelayRoomSession';

import { storyRelayCollection, type StoryRelayDraft } from '../storyRelayCollection';

export type { RelayCollectionStatus as StoryRelayFinalizationStatus } from '@/features/room/model/relayCollection';

export function useStoryRelayAutoSubmission(
  state: StoryRelayState,
  userId: string,
  session: StoryRelayRoomSession,
  inputs: Pick<ReadonlyMap<number, StoryRelayDraft>, 'get'>,
) {
  return useRelayCollection(state, userId, session, storyRelayCollection(session, inputs));
}
