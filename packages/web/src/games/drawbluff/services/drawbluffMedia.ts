import { DRAWBLUFF_STATE_CODEC } from '@game-judge/game-engine/games/drawbluff/public';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import { DRAWING_CANVAS_BACKGROUND } from '@/features/drawing/model/drawing';
import {
  createDrawingMediaTransport,
  type DrawingMediaTransport,
} from '@/features/drawing/services/createDrawingMediaTransport';
import { createDrawingRenderer } from '@/features/drawing/services/createDrawingRenderer';

/** Uploads consume only the outcome. The room link supplies the displayed state. */
export type DrawbluffMedia = DrawingMediaTransport<BaseGameState<'drawbluff'>>;

export const drawbluffMedia: DrawbluffMedia = createDrawingMediaTransport({
  gameId: 'drawbluff',
  gameName: 'Drawbluff',
  stateCodec: DRAWBLUFF_STATE_CODEC,
});

export const drawbluffRenderer = createDrawingRenderer({
  width: 1024,
  height: 768,
  maxBytes: 2 * 1024 * 1024,
  backgroundColor: DRAWING_CANVAS_BACKGROUND,
  emptyDrawingMessage: '画作为空',
});
