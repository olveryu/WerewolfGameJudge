import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createViewStep, getActingSeat, shootingStatus } from './viewStep';

const COPY = defineCopy({
  name: '猎人',
  shortName: '猎',
  description:
    '夜晚被狼人袭击出局，或白天被投票放逐出局时，你可以开枪带走一名玩家；被毒杀或因其他原因出局时，不能开枪',
  triggerText: '夜晚被狼人袭击出局，或白天被投票放逐出局时，你可以开枪带走一名玩家',
  restrictionText: '被毒杀或因其他原因出局时，不能开枪',
  stepTitle: '技能发动确认',
  viewTitle: '技能状态',
  canShoot: '可以发动技能',
  cannotShoot: '不能发动技能',
  reviewCanShoot: '可以发动',
  reviewCannotShoot: '不能发动',
});

export const hunter = defineRole({
  id: 'hunter',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🏹',
    description: COPY.description,
    sections: { trigger: COPY.triggerText, restriction: COPY.restrictionText },
    tags: ['kill'],
  },
  traits: { faction: 'god', team: 'good' },
  steps: [
    createViewStep({
      id: 'hunterConfirm',
      roleId: 'hunter',
      roleName: COPY.name,
      stepTitle: COPY.stepTitle,
      viewTitle: COPY.viewTitle,
      content: (context) =>
        shootingStatus(context.canShootAtNight(getActingSeat(context), 'hunter'), COPY),
      reviewPhrase: (context) =>
        context.canShootAtNight(getActingSeat(context), 'hunter')
          ? COPY.reviewCanShoot
          : COPY.reviewCannotShoot,
    }),
  ],
});
