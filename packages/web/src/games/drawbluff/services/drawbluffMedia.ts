import {
  DRAWBLUFF_STATE_CODEC,
  type DrawbluffState,
  type DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '@game-judge/game-engine/platform/drawing/replay';

import { DRAWING_CANVAS_BACKGROUND } from '@/features/drawing/model/drawing';
import {
  createDrawingMediaTransport,
  type DrawingMediaTransport,
} from '@/features/drawing/services/createDrawingMediaTransport';
import { createDrawingRenderer } from '@/features/drawing/services/createDrawingRenderer';

/** Production returns the full receipt; the offline room returns its viewer projection. */
export type DrawbluffMedia = DrawingMediaTransport<DrawbluffState | DrawbluffView>;

export const drawbluffMedia: DrawbluffMedia = createDrawingMediaTransport({
  gameId: 'drawbluff',
  gameName: 'Drawbluff',
  stateCodec: DRAWBLUFF_STATE_CODEC,
});

export const drawbluffRenderer = createDrawingRenderer({
  width: CANVAS_WIDTH,
  height: CANVAS_HEIGHT,
  maxBytes: 2 * 1024 * 1024,
  backgroundColor: DRAWING_CANVAS_BACKGROUND,
  emptyDrawingMessage: '画作为空',
});
