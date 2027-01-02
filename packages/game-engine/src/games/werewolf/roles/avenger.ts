import { defineCopy } from '../../../platform/steps';
import { defineRole, type WerewolfRoleStepContext } from './role';
import { createViewStep, getActingSeat } from './viewStep';

const COPY = defineCopy({
  name: '复仇者',
  shortName: '仇',
  description:
    '首夜获知自身阵营；若影子模仿你，你与影子绑定；预言家查验你时，结果始终为好人；未绑定时，若影子模仿狼人阵营或影子为底牌，你属于好人阵营，算神职；未绑定时，若影子模仿其他阵营，你属于狼人阵营，与其他狼人互不相认；作为狼人，其他狼人全部出局后，你可主导袭击；未绑定时，无论白天还是夜晚出局，你都可以刺杀一名玩家，即使被毒杀也能刺杀；刺杀命中敌方有效，命中己方无效；若刺杀命中未变身的影子，你单独胜利；绑定后，你与影子失去原技能，成为同生共死的第三方，你出局时不能刺杀；绑定后从第二夜起，每晚影子轮次你们一起睁眼，可袭击一名玩家，无视一切保护效果；未绑定时，随自身阵营胜利；绑定后，你与影子需屠城才能胜利',
  skillText: '首夜获知自身阵营；若影子模仿你，你与影子绑定',
  passiveText:
    '预言家查验你时，结果始终为好人；未绑定时，若影子模仿狼人阵营或影子为底牌，你属于好人阵营，算神职；未绑定时，若影子模仿其他阵营，你属于狼人阵营，与其他狼人互不相认；作为狼人，其他狼人全部出局后，你可主导袭击',
  triggerText:
    '未绑定时，无论白天还是夜晚出局，你都可以刺杀一名玩家，即使被毒杀也能刺杀；刺杀命中敌方有效，命中己方无效；若刺杀命中未变身的影子，你单独胜利',
  specialText:
    '绑定后，你与影子失去原技能，成为同生共死的第三方，你出局时不能刺杀；绑定后从第二夜起，每晚影子轮次你们一起睁眼，可袭击一名玩家，无视一切保护效果',
  winConditionText: '未绑定时，随自身阵营胜利；绑定后，你与影子需屠城才能胜利',
  stepTitle: '阵营确认',
  viewTitle: '阵营',
  good: '你属于好人阵营',
  wolf: '你属于狼人阵营',
  bonded: '你与影子绑定，同属第三方阵营',
  confirmed: '已确认阵营',
});

/**
 * Good when the shadow mimics a wolf or is a bottom card, wolf otherwise; mimicked itself,
 * bonded.
 */
function getAvengerFaction(
  context: WerewolfRoleStepContext,
  avengerSeat: number,
): 'good' | 'wolf' | 'bonded' {
  const shadow = context.facts.selections.find((selection) => selection.roleId === 'shadow');
  // Rule: with no mimic target (the shadow card was left as a bottom card) the avenger is good.
  if (shadow === undefined) return 'good';
  if (shadow.landingSeat === avengerSeat) return 'bonded';
  return context.teamOfRole(context.role.roleOf(shadow.landingSeat)) === 'wolf' ? 'good' : 'wolf';
}

export const avenger = defineRole({
  id: 'avenger',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '⚔️',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      special: COPY.specialText,
      winCondition: COPY.winConditionText,
    },
    tags: ['kill', 'link'],
  },
  traits: { faction: 'special', team: 'third' },
  steps: [
    createViewStep({
      id: 'avengerConfirm',
      roleId: 'avenger',
      roleName: COPY.name,
      stepTitle: COPY.stepTitle,
      viewTitle: COPY.viewTitle,
      reviewPhrase: () => COPY.confirmed,
      content: (context) => {
        switch (getAvengerFaction(context, getActingSeat(context))) {
          case 'good':
            return COPY.good;
          case 'wolf':
            return COPY.wolf;
          case 'bonded':
            return COPY.bonded;
        }
      },
    }),
  ],
});
