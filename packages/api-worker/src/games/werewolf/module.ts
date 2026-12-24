/** Worker runtime module for Werewolf. */

import {
  parseWerewolfPublicStats,
  projectWerewolfStateForUser,
  WEREWOLF_STATE_CODEC,
  WEREWOLF_VIEW_CODEC,
  werewolfEngine,
} from '@game-judge/game-engine/games/werewolf/public';

import { settleDueBusinessKey, settleDueDeliveryAt } from '../../platform/gameModules/settleDue';
import { defineWorkerGameModule } from '../../platform/gameModules/workerModule';
import { werewolfAssistantRoute } from './assistant/routes';
import { handleWerewolfEffect, werewolfEffectSchema } from './effects';
import { getWerewolfPublicUserStats } from './publicUserStats';
import {
  werewolfCreateConfigSchema,
  werewolfInternalCommandSchema,
  werewolfPublicCommandSchema,
} from './schemas';

export const werewolfWorkerModule = defineWorkerGameModule({
  gameType: 'werewolf',
  engine: werewolfEngine,
  stateCodec: WEREWOLF_STATE_CODEC,
  hasPhaseChanged: (previous, next) =>
    previous.status !== next.status ||
    previous.nightState?.slice.current?.serial !== next.nightState?.slice.current?.serial ||
    previous.sheriffElection?.phase !== next.sheriffElection?.phase,
  snapshotDelivery: {
    kind: 'perViewer',
    projectStateForUser: projectWerewolfStateForUser,
    viewCodec: WEREWOLF_VIEW_CODEC,
    replaysCurrentState: true,
  },
  createConfigSchema: werewolfCreateConfigSchema,
  publicCommandSchema: werewolfPublicCommandSchema,
  internalCommandSchema: werewolfInternalCommandSchema,
  effectSchema: werewolfEffectSchema,
  httpRoutes: [werewolfAssistantRoute],
  parsePublicUserStats: parseWerewolfPublicStats,
  getPublicUserStats: getWerewolfPublicUserStats,
  getEffectBusinessKey: (effect, context) => {
    switch (effect.type) {
      case 'werewolf.mvp.awarded':
        return effect.payload.roundId;
      case 'werewolf.settle.due':
        return settleDueBusinessKey('werewolf:settle', effect.payload);
      case 'werewolf.game.ended':
        return `revision:${context.createdRevision}`;
    }
  },
  // The settle effect is the room's wake-up for an armed deadline:
  // park it in the outbox until its deadline.
  getEffectDeliveryAt: (effect) =>
    effect.type === 'werewolf.settle.due' ? settleDueDeliveryAt(effect.payload) : null,
  handleEffect: handleWerewolfEffect,
});
