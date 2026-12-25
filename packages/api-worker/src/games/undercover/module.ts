/** Undercover Worker module; domain state and command authority remain in the pure engine. */

import {
  parseUndercoverPublicStats,
  UNDERCOVER_STATE_CODEC,
  undercoverEngine,
} from '@game-judge/game-engine/games/undercover/public';

import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { undercoverAssistantRoute } from './assistant';
import { getUndercoverEffectFailureCommand, handleUndercoverEffect } from './effects';
import { getUndercoverPublicUserStats } from './publicUserStats';
import {
  undercoverCreateConfigSchema,
  undercoverEffectSchema,
  undercoverInternalCommandSchema,
  undercoverPublicCommandSchema,
} from './schemas';

export const undercoverWorkerModule = defineWorkerGameModule({
  gameType: 'undercover',
  engine: undercoverEngine,
  stateCodec: UNDERCOVER_STATE_CODEC,
  createConfigSchema: undercoverCreateConfigSchema,
  publicCommandSchema: undercoverPublicCommandSchema,
  internalCommandSchema: undercoverInternalCommandSchema,
  effectSchema: undercoverEffectSchema,
  isRoomOnlyEffect: (effect) => effect.type === 'undercover.word.select',
  parsePublicUserStats: parseUndercoverPublicStats,
  getPublicUserStats: getUndercoverPublicUserStats,
  httpRoutes: [undercoverAssistantRoute],
  handleEffect: handleUndercoverEffect,
  getEffectFailureCommand: getUndercoverEffectFailureCommand,
  canReplayFailedEffect: (effect) => effect.type === 'undercover.game.completed',
});
