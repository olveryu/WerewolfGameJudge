/** Worker runtime module for Drawbluff (画里有话). */

import {
  DRAWBLUFF_STATE_CODEC,
  drawbluffEngine,
  parseDrawbluffPublicStats,
} from '@game-judge/game-engine/games/drawbluff/public';

import { settleDueBusinessKey, settleDueDeliveryAt } from '../../platform/gameModules/settleDue';
import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { drawbluffAssistantRoute } from './assistant';
import { drawbluffEffectSchema, handleDrawbluffEffect } from './effects';
import { drawbluffMediaRoutes } from './mediaRoutes';
import { getDrawbluffPublicUserStats } from './publicUserStats';
import {
  drawbluffCreateConfigSchema,
  drawbluffInternalCommandSchema,
  drawbluffPublicCommandSchema,
} from './schemas';

export const drawbluffWorkerModule = defineWorkerGameModule({
  gameType: 'drawbluff',
  engine: drawbluffEngine,
  stateCodec: DRAWBLUFF_STATE_CODEC,
  quietSuccessCommands: ['drawbluff.reaction.submit'],
  createConfigSchema: drawbluffCreateConfigSchema,
  publicCommandSchema: drawbluffPublicCommandSchema,
  internalCommandSchema: drawbluffInternalCommandSchema,
  effectSchema: drawbluffEffectSchema,
  isRoomOnlyEffect: (effect, creationId) =>
    effect.type === 'drawbluff.settle.due' ||
    effect.type === 'drawbluff.words.deal' ||
    (effect.type === 'drawbluff.drawing.discard' &&
      effect.payload.objectKey.startsWith(`drawbluff/${creationId}/`)),
  parsePublicUserStats: parseDrawbluffPublicStats,
  getPublicUserStats: getDrawbluffPublicUserStats,
  httpRoutes: [
    drawbluffAssistantRoute,
    { path: '/api/games/drawbluff/rooms', router: drawbluffMediaRoutes },
  ],
  getEffectBusinessKey: (effect, context) => {
    switch (effect.type) {
      case 'drawbluff.settle.due':
        return settleDueBusinessKey('drawbluff:settle', effect.payload);
      case 'drawbluff.drawing.discard':
        return `drawbluff:discard:${context.createdRevision}`;
      case 'drawbluff.words.deal':
        return `drawbluff:words-deal:${effect.payload.gameSequence}:${effect.payload.round}`;
      case 'drawbluff.word.recordSeen':
        return `drawbluff:word-seen:${effect.payload.gameSequence}:${effect.payload.round}:${effect.payload.pictureIndex}`;
      case 'drawbluff.game.completed':
        return `drawbluff:game-completed:${context.createdRevision}:${effect.payload.roundId}`;
    }
  },
  getEffectDeliveryAt: (effect) =>
    effect.type === 'drawbluff.settle.due' ? settleDueDeliveryAt(effect.payload) : null,
  getEffectFailureCommand: (effect, state) =>
    effect.type === 'drawbluff.words.deal' &&
    state.gameSequence === effect.payload.gameSequence &&
    state.match?.stage === 'waitingWords' &&
    state.match.round === effect.payload.round
      ? {
          type: 'drawbluff.words.failed',
          gameSequence: effect.payload.gameSequence,
          round: effect.payload.round,
          reason: 'failure',
        }
      : null,
  handleEffect: handleDrawbluffEffect,
});
