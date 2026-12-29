import {
  getSpotmatchViewModel,
  type SpotmatchState,
} from '@game-judge/game-engine/games/spotmatch/public';

import { rosterSeatPlayer } from '@/features/room/model/createRoomSeatDataSource';
import { rankingAvatarForPlayer } from '@/features/room/model/rankingAvatar';
import { reviewSettings } from '@/features/room/review/reviewConfiguration';
import type { RoomReviewDocument } from '@/features/room/review/types';

import { spotmatchRanking } from '../room/SpotmatchResults';
import { createSpotmatchRoomSummarySettings } from '../room/spotmatchRoomAdapter';

export function toSpotmatchReviewDocument(input: {
  readonly state: SpotmatchState;
  readonly roomCode: string;
}): RoomReviewDocument {
  const { state, roomCode } = input;
  if (state.phase.kind !== 'ended') {
    throw new Error(`[FAIL-FAST] Spotmatch review built in phase ${state.phase.kind}`);
  }
  const view = getSpotmatchViewModel(state, null);
  const rows = spotmatchRanking(state, view, (seat) => {
    const occupant = state.roster[seat];
    if (!occupant) throw new Error(`[FAIL-FAST] Missing spotmatch participant ${seat}`);
    return rankingAvatarForPlayer(rosterSeatPlayer(occupant, seat));
  });
  return {
    roundKey: `game-${state.gameSequence}`,
    kicker: `一眼成对 · 第 ${state.gameSequence} 局`,
    fileStem: `spotmatch-${roomCode}-${state.gameSequence}`,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          { kind: 'section', title: '本局配置' },
          reviewSettings(createSpotmatchRoomSummarySettings(state.config)),
          { kind: 'ranking', variant: 'final', rows },
          { kind: 'paragraph', caption: null, text: '按剩余张数排名，同数并列', isMissing: false },
        ],
      },
    ],
  };
}
