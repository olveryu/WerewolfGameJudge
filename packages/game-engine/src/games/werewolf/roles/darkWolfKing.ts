import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createViewStep, getActingSeat, shootingStatus } from './viewStep';

const COPY = defineCopy({
  canShoot: '可以发动技能',
  cannotShoot: '不能发动技能',
  reviewCanShoot: '可以发动',
  reviewCannotShoot: '不能发动',
  name: '狼王',
  shortName: '王',
  description:
    '每晚与狼队共同睁眼进行袭击；狼队行动结束后，在狼王轮次单独睁眼确认开枪状态；夜晚被狼人袭击出局，或白天被投票放逐出局时，你可以开枪带走一名玩家；自爆、被毒杀或因其他原因出局时，不能开枪',
  skillText: '每晚与狼队共同睁眼进行袭击；狼队行动结束后，在狼王轮次单独睁眼确认开枪状态',
  triggerText: '夜晚被狼人袭击出局，或白天被投票放逐出局时，你可以开枪带走一名玩家',
  restrictionText: '自爆、被毒杀或因其他原因出局时，不能开枪',
  stepTitle: '技能发动确认',
  viewTitle: '技能状态',
});

export const darkWolfKing = defineRole({
  id: 'darkWolfKing',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🖤🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
    },
    tags: ['kill'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
  steps: [
    createViewStep({
      id: 'darkWolfKingConfirm',
      roleId: 'darkWolfKing',
      roleName: COPY.name,
      stepTitle: COPY.stepTitle,
      viewTitle: COPY.viewTitle,
      content: (context) =>
        shootingStatus(context.canShootAtNight(getActingSeat(context), 'darkWolfKing'), COPY),
      reviewPhrase: (context) =>
        context.canShootAtNight(getActingSeat(context), 'darkWolfKing')
          ? COPY.reviewCanShoot
          : COPY.reviewCannotShoot,
    }),
  ],
});
