/** DrawGuess drawing media transport (shared factory instance). */

import {
  DRAWGUESS_VIEW_CODEC,
  type DrawGuessView,
} from '@game-judge/game-engine/games/drawguess/public';

import {
  createDrawingMediaTransport,
  type DrawingMediaTransport,
} from '@/features/drawing/services/createDrawingMediaTransport';

export const drawGuessMediaTransport: DrawingMediaTransport<DrawGuessView> =
  createDrawingMediaTransport({
    gameId: 'drawguess',
    gameName: 'DrawGuess',
    stateCodec: DRAWGUESS_VIEW_CODEC,
  });
