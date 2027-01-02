import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, formatIdolSelection, IDOL_ACTION_COPY } from './roleSteps';

const COPY = defineCopy({
  name: '混血儿',
  shortName: '混',
  description: '首夜必须选择一名其他玩家作为榜样；你不会获知榜样的具体身份；你的胜利条件与榜样相同',
  skillText: '首夜必须选择一名其他玩家作为榜样；你不会获知榜样的具体身份',
  winConditionText: '你的胜利条件与榜样相同',
  ruleHint: '你的胜利条件与榜样相同',
});

export const slacker = defineRole({
  id: 'slacker',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '😴',
    description: COPY.description,
    sections: { skill: COPY.skillText, winCondition: COPY.winConditionText },
    tags: ['follow'],
  },
  traits: { faction: 'special', team: 'third' },
  steps: [
    createSingleTargetStep({
      id: 'slackerChooseIdol',
      roleId: 'slacker',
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
