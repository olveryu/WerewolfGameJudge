/** 猜猜我是谁本局复盘贡献：终局身份全公开，对所有观看者开放，任何读者都可分享，打开前无需确认。 */

import type { ForeheadView } from '@game-judge/game-engine/games/forehead/public';

import type { RoomReviewContribution } from '@/features/room/review/types';

import { toForeheadReviewDocument } from './toForeheadReviewDocument';

/** The Forehead review: available to every viewer once the game ended. */
export const foreheadReview: RoomReviewContribution<ForeheadView> = {
  resolve: ({ state, roomCode }) =>
    state.phase.kind === 'ended'
      ? {
          kind: 'available',
          document: toForeheadReviewDocument({ state, roomCode }),
          sharing: { isAllowed: true },
          confirmation: null,
        }
      : { kind: 'notEnded' },
};
