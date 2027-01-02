import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, getActingSeat } from './roleSteps';

const COPY = defineCopy({
  name: '摄梦人',
  shortName: '摄',
  description:
    '每晚可选择一名其他玩家成为梦游者；梦游者不知道自己被摄梦，且当晚免疫夜间伤害；若你在夜间出局，当晚的梦游者随你一同出局；若你连续两晚对同一名玩家摄梦，该玩家在第二晚出局',
  skillText: '每晚可选择一名其他玩家成为梦游者；梦游者不知道自己被摄梦，且当晚免疫夜间伤害',
  triggerText:
    '若你在夜间出局，当晚的梦游者随你一同出局；若你连续两晚对同一名玩家摄梦，该玩家在第二晚出局',
  action: '摄梦',
});

export const dreamcatcher = defineRole({
  id: 'dreamcatcher',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🌙',
    description: COPY.description,
    sections: { skill: COPY.skillText, trigger: COPY.triggerText },
    tags: ['protect', 'link'],
    englishName: 'Dreamcatcher',
  },
  traits: { faction: 'god', team: 'good' },
  steps: [
    createSingleTargetStep({
      id: 'dreamcatcherDream',
      roleId: 'dreamcatcher',
      roleName: COPY.name,
      actionName: COPY.action,
      skippable: true,
      canTargetSelf: false,
      selectionEffects: (context, selection) => {
        const actorSeat = getActingSeat(context);
        return {
          disabledAbilities: [],
          deathEffects: [
            {
              kind: 'link',
              source: actorSeat,
              from: actorSeat,
              to: selection.landingSeat,
              cause: 'dreamcatcherLink',
              isMutual: false,
              bypassShelter: true,
            },
            { kind: 'shelter', source: actorSeat, target: selection.landingSeat },
          ],
        };
      },
    }),
  ],
});
