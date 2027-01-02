import { defineCopy } from '../../../platform/steps';
import type { PresenceDeclaration } from './presence';
import { defineRole } from './role';
import { createCardSelectionStep } from './roleSteps';

const COPY = defineCopy({
  name: '盗贼',
  shortName: '窃',
  emoji: '🃏',
  description:
    '首夜第一个睁眼，从法官手中的两张底牌中选择一张，永久成为该角色；被查验时，以你选择的身份为准；两张底牌中最多包含一张狼人阵营的牌；若底牌中有狼人阵营的牌，你必须选择该牌；未被选中的底牌角色仍会照常播报夜间行动，但无人操作',
  skillText: '首夜第一个睁眼，从法官手中的两张底牌中选择一张，永久成为该角色',
  passiveText: '被查验时，以你选择的身份为准',
  restrictionText: '两张底牌中最多包含一张狼人阵营的牌；若底牌中有狼人阵营的牌，你必须选择该牌',
  specialText: '未被选中的底牌角色仍会照常播报夜间行动，但无人操作',
  action: '选择底牌',
  hasWolf: '底牌含狼人阵营',
  noWolf: '底牌均为好人阵营',
  resultTitle: '选择的身份',
});

export const thiefPresence = [
  {
    role: 'thief',
    effect: {
      kind: 'useBottomCardSelection',
      deck: {
        size: 2,
        // At most one wolf-faction card.
        isLegal: (cards) => cards.filter((card) => card.faction === 'wolf').length <= 1,
      },
    },
  },
] as const satisfies readonly PresenceDeclaration<'thief'>[];

export const thief = defineRole({
  id: 'thief',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: COPY.emoji,
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['transform'],
  },
  traits: { faction: 'special', team: 'good' },
  presence: thiefPresence[0],
  steps: [
    createCardSelectionStep({
      id: 'thiefChoose',
      roleId: 'thief',
      roleName: COPY.name,
      actionName: COPY.action,
      hint: (cards) => (cards.some((card) => card.faction === 'wolf') ? COPY.hasWolf : COPY.noWolf),
      resultTitle: COPY.resultTitle,
      identityChange: 'replaceCurrentRole',
      mustChooseWolfWhenAvailable: true,
    }),
  ],
});
