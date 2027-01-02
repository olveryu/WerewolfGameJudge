import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, getActingSeat } from './roleSteps';

const COPY = defineCopy({
  name: '狼美人',
  shortName: '美',
  description:
    '每晚先与狼队共同睁眼进行袭击；狼队行动结束后单独睁眼，可魅惑一名其他玩家；被魅惑者不知道自己被魅惑；你出局时，被魅惑者随之殉情出局；不能自爆；不能袭击自己',
  skillText:
    '每晚先与狼队共同睁眼进行袭击；狼队行动结束后单独睁眼，可魅惑一名其他玩家；被魅惑者不知道自己被魅惑',
  triggerText: '你出局时，被魅惑者随之殉情出局',
  restrictionText: '不能自爆；不能袭击自己',
  action: '魅惑',
});

export const wolfQueen = defineRole({
  id: 'wolfQueen',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '👸🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
    },
    tags: ['control', 'link'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
    wolfKillTargetForbidden: true,
  },
  steps: [
    createSingleTargetStep({
      id: 'wolfQueenCharm',
      roleId: 'wolfQueen',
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
              cause: 'wolfQueenLink',
              isMutual: false,
            },
          ],
        };
      },
    }),
  ],
});
