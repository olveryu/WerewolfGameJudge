import { formatSeat } from '../../../platform/room/formatSeat';
import { defineCopy, renderCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, formatIdolSelection, IDOL_ACTION_COPY } from './roleSteps';

const COPY = defineCopy({
  name: '野孩子',
  shortName: '野',
  description:
    '首夜必须选择一名其他玩家作为榜样；无论榜样因何种原因出局，只要你仍然存活，你就变为狼人；若你先于榜样出局，你始终属于好人阵营；未变身时，随好人阵营胜利；变为狼人后，随狼人阵营胜利',
  skillText: '首夜必须选择一名其他玩家作为榜样',
  triggerText:
    '无论榜样因何种原因出局，只要你仍然存活，你就变为狼人；若你先于榜样出局，你始终属于好人阵营',
  winConditionText: '未变身时，随好人阵营胜利；变为狼人后，随狼人阵营胜利',
  ruleHint: '榜样出局时你将变为狼人',
  label: '查看变身结果',
  prompt: '请确认你当前的身份',
  title: '变身结果',
  transformed: '你的榜样已出局，你已变为狼人',
  review: '{seat}野孩子因榜样出局变为狼人',
});

export const wildChild = defineRole({
  id: 'wildChild',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '👶',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      winCondition: COPY.winConditionText,
    },
    tags: ['transform', 'link'],
  },
  traits: { faction: 'special', team: 'third' },
  onTargetDeath: {
    becomesRoleId: 'wolf',
    view: {
      label: COPY.label,
      prompt: COPY.prompt,
      title: COPY.title,
      content: () => COPY.transformed,
      reviewLine: (seat) => renderCopy(COPY.review, { seat: formatSeat(seat) }),
    },
  },
  steps: [
    createSingleTargetStep({
      id: 'wildChildChooseIdol',
      roleId: 'wildChild',
      roleName: COPY.name,
      actionName: IDOL_ACTION_COPY.action,
      prompt: IDOL_ACTION_COPY.prompt,
      phrase: formatIdolSelection,
      ruleHints: () => [COPY.ruleHint],
      skippable: false,
      canTargetSelf: false,
    }),
  ],
});
