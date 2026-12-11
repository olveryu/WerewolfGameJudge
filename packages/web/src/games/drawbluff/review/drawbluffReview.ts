/**
 * 画里有话本局复盘贡献：终局后对所有观看者开放（终局身份全公开），任何读者都
 * 可分享，打开前无需确认。
 */

import type { DrawbluffView } from '@game-judge/game-engine/games/drawbluff/public';

import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { ApiError } from '@/platform/http/ApiError';

import { drawbluffMedia } from '../services/drawbluffMedia';
import { toDrawbluffReviewDocument } from './toDrawbluffReviewDocument';

/** The Drawbluff review: available to every viewer once the game ended. */
export function createDrawbluffReview(
  media: DrawingMediaTransport<DrawbluffView>,
): RoomReviewContribution<DrawbluffView> {
  return {
    resolve: ({ state, roomCode }) =>
      state.phase.kind === 'ended'
        ? {
            kind: 'available',
            document: toDrawbluffReviewDocument({
              state,
              roomCode,
              loadDrawing: async (entryId, signal) => {
                try {
                  return {
                    kind: 'loaded',
                    dataUri: await media.readDrawingDataUri(roomCode, entryId, null, signal),
                  };
                } catch (error: unknown) {
                  if (error instanceof ApiError && error.isHttp() && error.status === 410)
                    return { kind: 'unavailable', message: '画作已过期' };
                  throw error;
                }
              },
            }),
            sharing: { isAllowed: true },
            confirmation: null,
          }
        : { kind: 'notEnded' },
  };
}

export const drawbluffReview = createDrawbluffReview(drawbluffMedia);
