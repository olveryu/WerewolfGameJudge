/** Worker runtime module for FibKing. */

import {
  FIB_STATE_CODEC,
  fibEngine,
  parseFibPublicStats,
} from '@game-judge/game-engine/games/fibking/public';

import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { fibkingAssistantRoute } from './assistant';
import { fibEffectSchema, getFibEffectFailureCommand, handleFibEffect } from './effects';
import { getFibPublicUserStats } from './publicUserStats';
import { fibCreateConfigSchema, fibInternalCommandSchema, fibPublicCommandSchema } from './schemas';

export const fibWorkerModule = defineWorkerGameModule({
  gameType: 'fibking',
  engine: fibEngine,
  stateCodec: FIB_STATE_CODEC,
  createConfigSchema: fibCreateConfigSchema,
  publicCommandSchema: fibPublicCommandSchema,
  internalCommandSchema: fibInternalCommandSchema,
  effectSchema: fibEffectSchema,
  isRoomOnlyEffect: (effect) => effect.type === 'fibking.word.select',
  httpRoutes: [fibkingAssistantRoute],
  parsePublicUserStats: parseFibPublicStats,
  getPublicUserStats: getFibPublicUserStats,
  handleEffect: handleFibEffect,
  getEffectFailureCommand: getFibEffectFailureCommand,
  canReplayFailedEffect: (effect) => effect.type === 'fibking.game.completed',
});
