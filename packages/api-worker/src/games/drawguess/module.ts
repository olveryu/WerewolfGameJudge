/** Worker runtime module for DrawGuess (经典你画我猜). */

import {
  createDrawingDelta,
  DRAWGUESS_STATE_CODEC,
  drawGuessEngine,
  parseDrawGuessPublicStats,
} from '@game-judge/game-engine/games/drawguess/public';

import { settleDueBusinessKey, settleDueDeliveryAt } from '../../platform/gameModules/settleDue';
import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { drawguessAssistantRoute } from './assistant';
import { drawGuessEffectSchema, handleDrawGuessEffect } from './effects';
import { drawGuessMediaRoutes } from './mediaRoutes';
import { getDrawGuessPublicUserStats } from './publicUserStats';
import {
  drawGuessCreateConfigSchema,
  drawGuessInternalCommandSchema,
  drawGuessPublicCommandSchema,
} from './schemas';

export const drawGuessWorkerModule = defineWorkerGameModule({
  gameType: 'drawguess',
  engine: drawGuessEngine,
  stateCodec: DRAWGUESS_STATE_CODEC,
  createDelta: createDrawingDelta,
  quietSuccessCommands: [
    'drawguess.stroke.add',
    'drawguess.stroke.undo',
    'drawguess.stroke.clear',
    'drawguess.guess.submit',
    'drawguess.reaction.send',
  ],
  replaysCurrentState: true,
  createConfigSchema: drawGuessCreateConfigSchema,
  publicCommandSchema: drawGuessPublicCommandSchema,
  internalCommandSchema: drawGuessInternalCommandSchema,
  effectSchema: drawGuessEffectSchema,
  isRoomOnlyEffect: (effect) =>
    effect.type === 'drawguess.words.deal' ||
    effect.type === 'drawguess.settle.due' ||
    effect.type === 'drawguess.hint.due',
  parsePublicUserStats: parseDrawGuessPublicStats,
  getPublicUserStats: getDrawGuessPublicUserStats,
  httpRoutes: [
    drawguessAssistantRoute,
    {
      path: '/api/games/drawguess/rooms',
      router: drawGuessMediaRoutes,
    },
  ],
  getEffectBusinessKey: (effect, context) => {
    switch (effect.type) {
      case 'drawguess.hint.due':
        return settleDueBusinessKey('drawguess:hint', effect.payload);
      case 'drawguess.settle.due':
        return settleDueBusinessKey('drawguess:settle', effect.payload);
      case 'drawguess.words.deal':
        return `drawguess:words-deal:${context.createdRevision}:${effect.payload.turnIndex}`;
      case 'drawguess.word.recordSeen':
        return `drawguess:word-seen:${context.createdRevision}:${effect.payload.turnIndex}`;
      case 'drawguess.game.completed':
        return `drawguess:game-completed:${context.createdRevision}:${effect.payload.roundId}`;
    }
  },
  getEffectDeliveryAt: (effect) =>
    effect.type === 'drawguess.settle.due' || effect.type === 'drawguess.hint.due'
      ? settleDueDeliveryAt(effect.payload)
      : null,
  handleEffect: handleDrawGuessEffect,
});
