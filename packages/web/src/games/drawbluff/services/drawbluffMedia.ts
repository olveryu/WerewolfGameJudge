import { DRAWBLUFF_VIEW_CODEC } from '@game-judge/game-engine/games/drawbluff/public';

import { DRAWING_CANVAS_BACKGROUND } from '@/features/drawing/model/drawing';
import { createDrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { createDrawingRenderer } from '@/features/drawing/services/createDrawingRenderer';

export const drawbluffMedia = createDrawingMediaTransport({
  gameId: 'drawbluff',
  gameName: 'Drawbluff',
  stateCodec: DRAWBLUFF_VIEW_CODEC,
});

export const drawbluffRenderer = createDrawingRenderer({
  width: 1024,
  height: 768,
  maxBytes: 2 * 1024 * 1024,
  backgroundColor: DRAWING_CANVAS_BACKGROUND,
  emptyDrawingMessage: '画作为空',
  allowEmptyDrawing: true,
});
