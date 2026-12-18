import type { PictionaryState } from '@game-judge/game-engine/games/pictionary/public';
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import { useState } from 'react';

import type { DrawingTaskInput } from '@/features/drawing/model/useSeatDrawingDraft';
import { useRelayCollection } from '@/features/room/controllers/useRelayCollection';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';

import { pictionaryCollection } from '../pictionaryCollection';

export type { RelayCollectionStatus as PictionarySubmissionStatus } from '@/features/room/model/relayCollection';
export type PictionaryTaskInput = DrawingTaskInput;

export function usePictionaryAutoSubmission(
  state: PictionaryState,
  userId: string,
  session: PictionaryRoomSession,
  inputs: Pick<ReadonlyMap<number, PictionaryTaskInput>, 'get'>,
) {
  const [source] = useState(newRequestId);
  return useRelayCollection(state, userId, session, pictionaryCollection(session, inputs, source));
}
