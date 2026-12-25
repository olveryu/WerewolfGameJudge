/** Worker runtime module for Pictionary. */

import {
  parsePictionaryPublicStats,
  PICTIONARY_STATE_CODEC,
  pictionaryEngine,
} from '@game-judge/game-engine/games/pictionary/public';

import { settleDueBusinessKey, settleDueDeliveryAt } from '../../platform/gameModules/settleDue';
import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { pictionaryAssistantRoute } from './assistant';
import { handlePictionaryEffect } from './effects';
import { pictionaryMediaRoutes } from './mediaRoutes';
import { getPictionaryPublicUserStats } from './publicUserStats';
import {
  pictionaryCreateConfigSchema,
  pictionaryEffectSchema,
  pictionaryInternalCommandSchema,
  pictionaryPublicCommandSchema,
} from './schemas';

export const pictionaryWorkerModule = defineWorkerGameModule({
  gameType: 'pictionary',
  engine: pictionaryEngine,
  stateCodec: PICTIONARY_STATE_CODEC,
  createConfigSchema: pictionaryCreateConfigSchema,
  publicCommandSchema: pictionaryPublicCommandSchema,
  internalCommandSchema: pictionaryInternalCommandSchema,
  effectSchema: pictionaryEffectSchema,
  isRoomOnlyEffect: (effect) =>
    effect.type === 'pictionary.words.deal' || effect.type === 'pictionary.settle.due',
  parsePublicUserStats: parsePictionaryPublicStats,
  getPublicUserStats: getPictionaryPublicUserStats,
  httpRoutes: [
    pictionaryAssistantRoute,
    {
      path: '/api/games/pictionary/rooms',
      router: pictionaryMediaRoutes,
    },
  ],
  getEffectBusinessKey: (effect) =>
    effect.type === 'pictionary.settle.due'
      ? settleDueBusinessKey('pictionary:settle', effect.payload)
      : effect.payload.roundId,
  // The settle effect is the room's wake-up for the armed stage
  // deadline: park it in the outbox until its deadline.
  getEffectDeliveryAt: (effect) =>
    effect.type === 'pictionary.settle.due' ? settleDueDeliveryAt(effect.payload) : null,
  handleEffect: handlePictionaryEffect,
  getEffectFailureCommand: (effect, state) =>
    effect.type === 'pictionary.words.deal' &&
    state.phase === 'dealing' &&
    state.roundId === effect.payload.roundId
      ? { type: 'pictionary.words.failed', roundId: effect.payload.roundId }
      : null,
});
