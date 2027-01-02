import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import {
  createIdentityCheckResult,
  createSingleTargetStep,
  getWolfTeammateRestriction,
  renderIdentityCheckResult,
} from './roleSteps';

const COPY = defineCopy({
  name: '狼巫',
  shortName: '巫',
  description:
    '每晚先与狼队共同睁眼进行袭击；狼队行动结束后单独睁眼，可查验一名非狼人阵营玩家，获知其具体角色名称；首夜查验仅获知身份；从第二夜起，若查验到纯白之女，纯白之女出局',
  skillText:
    '每晚先与狼队共同睁眼进行袭击；狼队行动结束后单独睁眼，可查验一名非狼人阵营玩家，获知其具体角色名称',
  triggerText: '首夜查验仅获知身份；从第二夜起，若查验到纯白之女，纯白之女出局',
  action: '查验',
  resultTitle: '查验结果',
});

export const wolfWitch = defineRole({
  id: 'wolfWitch',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🧙🐺',
    description: COPY.description,
    sections: { skill: COPY.skillText, trigger: COPY.triggerText },
    tags: ['check', 'kill'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
  steps: [
    createSingleTargetStep({
      id: 'wolfWitchCheck',
      roleId: 'wolfWitch',
      roleName: COPY.name,
      actionName: COPY.action,
      skippable: true,
      canTargetSelf: false,
      targetUnavailableReason: getWolfTeammateRestriction,
      result: createIdentityCheckResult,
      renderResult: (context, result) =>
        renderIdentityCheckResult(context, result, COPY.resultTitle),
    }),
  ],
});
