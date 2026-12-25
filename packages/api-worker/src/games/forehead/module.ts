/** Worker runtime module for Forehead (猜猜我是谁). */

import {
  FOREHEAD_STATE_CODEC,
  FOREHEAD_VIEW_CODEC,
  foreheadEngine,
  parseForeheadPublicStats,
  projectForeheadStateForUser,
} from '@game-judge/game-engine/games/forehead/public';

import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { foreheadEffectSchema, handleForeheadEffect } from './effects';
import { getForeheadPublicUserStats } from './publicUserStats';
import {
  foreheadCreateConfigSchema,
  foreheadInternalCommandSchema,
  foreheadPublicCommandSchema,
} from './schemas';

export const foreheadWorkerModule = defineWorkerGameModule({
  gameType: 'forehead',
  engine: foreheadEngine,
  stateCodec: FOREHEAD_STATE_CODEC,
  // Crossing cards out is frequent and moves no phase: its successes stay out of the room log.
  quietSuccessCommands: ['forehead.marks.set'],
  snapshotDelivery: {
    kind: 'perViewer',
    viewCodec: FOREHEAD_VIEW_CODEC,
    projectStateForUser: projectForeheadStateForUser,
    // A removed player loses sight of the cards, on an old receipt too.
    replaysCurrentState: true,
  },
  createConfigSchema: foreheadCreateConfigSchema,
  publicCommandSchema: foreheadPublicCommandSchema,
  internalCommandSchema: foreheadInternalCommandSchema,
  effectSchema: foreheadEffectSchema,
  parsePublicUserStats: parseForeheadPublicStats,
  getPublicUserStats: getForeheadPublicUserStats,
  httpRoutes: [],
  getEffectBusinessKey: (effect, context) =>
    `forehead:game-completed:${context.createdRevision}:${effect.payload.roundId}`,
  handleEffect: handleForeheadEffect,
});
