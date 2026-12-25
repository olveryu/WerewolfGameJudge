/**
 * The Avalon review contribution. A review exists once the game ended;
 * every identity is public by then, so everyone in the room — players
 * and spectators alike — reads and shares it, without a confirmation.
 * Only the public fields of the ended projection enter the document.
 */

import type { AvalonView } from '@game-judge/game-engine/games/avalon/public';

import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomReviewContribution } from '@/features/room/review/types';

import { createAvalonSeatDataSource } from '../room/avalonRoomAdapter';
import { toAvalonReviewDocument } from './toAvalonReviewDocument';

export const avalonReview: RoomReviewContribution<AvalonView> = {
  resolve: ({ state, roomCode, viewer }) => {
    if (state.phase !== 'ended') return { kind: 'notEnded' };
    const seats = createAvalonSeatDataSource({
      state,
      revision: state.gameSequence,
      userId: viewer.userId,
      controlledSeat: null,
    });
    return {
      kind: 'available',
      document: toAvalonReviewDocument({
        viewModel: state,
        avatarForSeat: (seat) => toRankingAvatar(seats, seat, state.gameType),
        roomCode,
        gameSequence: state.gameSequence,
      }),
      sharing: { isAllowed: true },
      confirmation: null,
    };
  },
};
