import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, getActingSeat } from './roleSteps';

const COPY = defineCopy({
  name: '守卫',
  shortName: '守',
  description:
    '每晚可守护一名玩家，使其当晚免受狼人袭击，可以选择自己；不能连续两晚守护同一名玩家；守护不能抵挡毒杀；被狼人袭击的玩家若同时受到守护和解药救治，仍然出局',
  skillText: '每晚可守护一名玩家，使其当晚免受狼人袭击，可以选择自己',
  restrictionText: '不能连续两晚守护同一名玩家；守护不能抵挡毒杀',
  specialText: '被狼人袭击的玩家若同时受到守护和解药救治，仍然出局',
  action: '守护',
});

export const guard = defineRole({
  id: 'guard',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🛡️',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['protect'],
  },
  traits: { faction: 'god', team: 'good' },
  steps: [
    createSingleTargetStep({
      id: 'guardProtect',
      roleId: 'guard',
      roleName: COPY.name,
      actionName: COPY.action,
      skippable: true,
      canTargetSelf: true,
      selectionEffects: (_context, selection) => ({
        disabledAbilities: [],
        deathEffects: [
          {
            kind: 'protect',
            source: getActingSeat(_context),
            target: selection.landingSeat,
            against: ['wolfKill'],
            conflictGroup: 'wolfSave',
          },
        ],
      }),
    }),
  ],
});
