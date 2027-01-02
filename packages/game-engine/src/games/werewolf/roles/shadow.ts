import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, getActingSeat, resolveRoleTarget } from './roleSteps';

const COPY = defineCopy({
  name: '影子',
  shortName: '影',
  description:
    '首夜必须选择一名其他玩家进行模仿；若模仿的是复仇者，你与复仇者立即绑定；未绑定时，模仿目标出局后，你继承其身份和技能状态；绑定后，你与复仇者失去原技能，成为同生共死的第三方；绑定后任意一人出局，另一人随之出局；绑定后从第二夜起，每晚影子轮次你们一起睁眼，可袭击一名玩家，无视一切保护效果；未绑定时，无论是否变身，你的胜利条件始终与模仿目标相同；绑定后，你与复仇者需屠城才能胜利',
  skillText: '首夜必须选择一名其他玩家进行模仿；若模仿的是复仇者，你与复仇者立即绑定',
  triggerText: '未绑定时，模仿目标出局后，你继承其身份和技能状态',
  specialText:
    '绑定后，你与复仇者失去原技能，成为同生共死的第三方；绑定后任意一人出局，另一人随之出局；绑定后从第二夜起，每晚影子轮次你们一起睁眼，可袭击一名玩家，无视一切保护效果',
  winConditionText:
    '未绑定时，无论是否变身，你的胜利条件始终与模仿目标相同；绑定后，你与复仇者需屠城才能胜利',
  action: '模仿',
  ruleHint: '其出局后你将继承其身份',
  bound: '（绑定）',
});

export const shadow = defineRole({
  id: 'shadow',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🌑',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      special: COPY.specialText,
      winCondition: COPY.winConditionText,
    },
    tags: ['transform', 'link'],
  },
  traits: { faction: 'special', team: 'third' },
  steps: [
    createSingleTargetStep({
      id: 'shadowChooseMimic',
      roleId: 'shadow',
      roleName: COPY.name,
      actionName: COPY.action,
      ruleHints: () => [COPY.ruleHint],
      skippable: false,
      canTargetSelf: false,
      reviewSuffix: (context, chosenSeat) =>
        context.role.roleOf(resolveRoleTarget(context, chosenSeat).landingSeat) === 'avenger'
          ? COPY.bound
          : null,
      selectionEffects: (context, selection) => {
        const targetRole = context.role.roleOf(selection.landingSeat);
        const actorSeat = getActingSeat(context);
        return {
          disabledAbilities: [],
          deathEffects:
            targetRole === 'avenger'
              ? [
                  {
                    kind: 'link',
                    source: actorSeat,
                    from: actorSeat,
                    to: selection.landingSeat,
                    cause: 'bondedLink',
                    isMutual: true,
                  },
                ]
              : [],
        };
      },
    }),
  ],
});
