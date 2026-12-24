/** Worker runtime module for DrawGuess (经典你画我猜). */

import {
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
  quietSuccessCommands: [
    'drawguess.stroke.add',
    'drawguess.stroke.undo',
    'drawguess.stroke.clear',
    'drawguess.guess.submit',
    'drawguess.reaction.send',
  ],
  snapshotDelivery: { kind: 'shared' },
  createConfigSchema: drawGuessCreateConfigSchema,
  publicCommandSchema: drawGuessPublicCommandSchema,
  internalCommandSchema: drawGuessInternalCommandSchema,
  effectSchema: drawGuessEffectSchema,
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
  // The settle effect is the room's wake-up for the armed phase
  // deadline: park it in the outbox until its deadline. Every other
  // effect keeps the existing immediate delivery.
  getEffectDeliveryAt: (effect) =>
    effect.type === 'drawguess.settle.due' ? settleDueDeliveryAt(effect.payload) : null,
  handleEffect: handleDrawGuessEffect,
});
