/** Story Relay Worker registration; uses shared command processing and durable product rewards. */

import {
  parseStoryRelayPublicStats,
  STORY_RELAY_STATE_CODEC,
  storyRelayEngine,
} from '@game-judge/game-engine/games/storyrelay/public';

import { settleDueBusinessKey, settleDueDeliveryAt } from '../../platform/gameModules/settleDue';
import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { storyrelayAssistantRoute } from './assistant';
import { handleStoryRelayEffect } from './effects';
import { getStoryRelayPublicUserStats } from './publicUserStats';
import {
  storyRelayCreateConfigSchema,
  storyRelayEffectSchema,
  storyRelayInternalCommandSchema,
  storyRelayPublicCommandSchema,
} from './schemas';

export const storyRelayWorkerModule = defineWorkerGameModule({
  gameType: 'storyrelay',
  engine: storyRelayEngine,
  stateCodec: STORY_RELAY_STATE_CODEC,
  createConfigSchema: storyRelayCreateConfigSchema,
  publicCommandSchema: storyRelayPublicCommandSchema,
  internalCommandSchema: storyRelayInternalCommandSchema,
  effectSchema: storyRelayEffectSchema,
  isRoomOnlyEffect: (effect) =>
    effect.type === 'storyrelay.words.deal' || effect.type === 'storyrelay.settle.due',
  parsePublicUserStats: parseStoryRelayPublicStats,
  getPublicUserStats: getStoryRelayPublicUserStats,
  httpRoutes: [storyrelayAssistantRoute],
  getEffectBusinessKey: (effect) =>
    effect.type === 'storyrelay.settle.due'
      ? settleDueBusinessKey('storyrelay:settle', effect.payload)
      : effect.payload.roundId,
  // The settle effect is the room's wake-up for the armed stage
  // deadline: park it in the outbox until its deadline.
  getEffectDeliveryAt: (effect) =>
    effect.type === 'storyrelay.settle.due' ? settleDueDeliveryAt(effect.payload) : null,
  handleEffect: handleStoryRelayEffect,
  getEffectFailureCommand: (effect, state) =>
    effect.type === 'storyrelay.words.deal' &&
    state.phase === 'dealing' &&
    state.roundId === effect.payload.roundId
      ? { type: 'storyrelay.words.failed', roundId: effect.payload.roundId }
      : null,
});
