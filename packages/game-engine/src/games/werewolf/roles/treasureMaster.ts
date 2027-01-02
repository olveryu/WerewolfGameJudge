import { defineCopy } from '../../../platform/steps';
import type { DealCard, PresenceDeclaration } from './presence';
import { defineRole } from './role';
import { createCardSelectionStep } from './roleSteps';

const COPY = defineCopy({
  name: '盗宝大师',
  shortName: '盗',
  emoji: '💎',
  description:
    '首夜在狼队之前单独睁眼，查看三张底牌；底牌固定为一张普通狼人牌、一张神职牌和一张平民牌，不含技能狼；每晚从神职牌和平民牌中选择一张，获得该角色的完整技能；你始终属于狼人阵营，不因选择底牌而改变；不与狼队见面，不共享狼队信息，不参与共同袭击；被查验时，以当晚选择的底牌身份为准；不能连续两晚选择同一张底牌；除特殊情况外，底牌技能仅当晚生效，未触发则失效；其他狼人全部出局后，你可以主导袭击；此时若选择蒙面人，且此前未触发过负伤免死，则白天被投票放逐时可以免死；触发此次免死后，你在当晚袭击两名不同的玩家，袭击结束后立即出局',
  skillText:
    '首夜在狼队之前单独睁眼，查看三张底牌；底牌固定为一张普通狼人牌、一张神职牌和一张平民牌，不含技能狼；每晚从神职牌和平民牌中选择一张，获得该角色的完整技能',
  passiveText:
    '你始终属于狼人阵营，不因选择底牌而改变；不与狼队见面，不共享狼队信息，不参与共同袭击；被查验时，以当晚选择的底牌身份为准',
  restrictionText: '不能连续两晚选择同一张底牌；除特殊情况外，底牌技能仅当晚生效，未触发则失效',
  specialText:
    '其他狼人全部出局后，你可以主导袭击；此时若选择蒙面人，且此前未触发过负伤免死，则白天被投票放逐时可以免死；触发此次免死后，你在当晚袭击两名不同的玩家，袭击结束后立即出局',
  action: '选择底牌',
  hint: '你的阵营：狼人阵营',
  resultTitle: '获得的技能',
  wolfCardUnavailable: '不可选择狼人阵营底牌',
  needsPlainWolf: '含盗宝大师时必须有至少 1 名普通狼人（底牌需要）',
  needsGod: '含盗宝大师时必须有至少 1 名神职（底牌需要）',
  needsVillager: '含盗宝大师时必须有至少 1 名村民（底牌需要）',
});

function isPlainWolf(card: DealCard): boolean {
  return card.roleId === 'wolf';
}

function countFaction(cards: readonly DealCard[], faction: DealCard['faction']): number {
  return cards.filter((card) => card.faction === faction).length;
}

export const treasureMasterPresence = [
  {
    role: 'treasureMaster',
    effect: {
      kind: 'useBottomCardSelection',
      deck: {
        size: 3,
        // One plain wolf, one god and one villager.
        isLegal: (cards) =>
          countFaction(cards, 'wolf') === 1 &&
          countFaction(cards, 'god') === 1 &&
          countFaction(cards, 'villager') === 1 &&
          cards.some(isPlainWolf),
        boardRequirement: (otherCards) => {
          if (!otherCards.some(isPlainWolf)) return COPY.needsPlainWolf;
          if (countFaction(otherCards, 'god') === 0) return COPY.needsGod;
          if (countFaction(otherCards, 'villager') === 0) return COPY.needsVillager;
          return null;
        },
        // Plague mode leaves no wolf card to set aside.
        isRemovedInPlagueMode: true,
      },
    },
  },
] as const satisfies readonly PresenceDeclaration<'treasureMaster'>[];

export const treasureMaster = defineRole({
  id: 'treasureMaster',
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
  traits: { faction: 'special', team: 'third' },
  presence: treasureMasterPresence[0],
  steps: [
    createCardSelectionStep({
      id: 'treasureMasterChoose',
      roleId: 'treasureMaster',
      roleName: COPY.name,
      actionName: COPY.action,
      hint: () => COPY.hint,
      resultTitle: COPY.resultTitle,
      identityChange: 'grantBorrowedAbility',
      cardUnavailableReason: (card) => (card.faction === 'wolf' ? COPY.wolfCardUnavailable : null),
    }),
  ],
});
