/**
 * The Avalon review contribution. A review exists once the game ended;
 * every identity is public by then, so everyone in the room — players
 * and spectators alike — reads and shares it, without a confirmation.
 * Only the public fields of the ended projection enter the document.
 */

import type { AvalonView } from '@game-judge/game-engine/games/avalon/public';

import type { RoomReviewContribution } from '@/features/room/review/types';

import { toAvalonReviewDocument } from './toAvalonReviewDocument';

export const avalonReview: RoomReviewContribution<AvalonView> = {
  resolve: ({ state, roomCode }) => {
    if (state.phase !== 'ended') return { kind: 'notEnded' };
    return {
      kind: 'available',
      document: toAvalonReviewDocument({
        viewModel: state,
        roomCode,
        gameSequence: state.gameSequence,
      }),
      sharing: { isAllowed: true },
      confirmation: null,
    };
  },
};
