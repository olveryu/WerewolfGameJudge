import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import {
  createIdentityCheckResult,
  createSingleTargetStep,
  renderIdentityCheckResult,
} from './roleSteps';

const COPY = defineCopy({
  name: '石像鬼',
  shortName: '石',
  description:
    '每晚在狼队行动结束后单独睁眼，可查验一名其他玩家，获知其具体角色名称；你与其他狼人互不相认；不参与狼队的共同袭击；其他狼人全部出局后，你可以主导袭击',
  skillText: '每晚在狼队行动结束后单独睁眼，可查验一名其他玩家，获知其具体角色名称',
  passiveText: '你与其他狼人互不相认；不参与狼队的共同袭击',
  specialText: '其他狼人全部出局后，你可以主导袭击',
  action: '查验',
  resultTitle: '查验结果',
});

export const gargoyle = defineRole({
  id: 'gargoyle',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🗿',
    description: COPY.description,
    sections: { skill: COPY.skillText, passive: COPY.passiveText, special: COPY.specialText },
    tags: ['check'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: false, participatesInWolfVote: false },
  },
  steps: [
    createSingleTargetStep({
      id: 'gargoyleCheck',
      roleId: 'gargoyle',
      roleName: COPY.name,
      actionName: COPY.action,
      skippable: true,
      canTargetSelf: false,
      result: createIdentityCheckResult,
      renderResult: (context, result) =>
        renderIdentityCheckResult(context, result, COPY.resultTitle),
    }),
  ],
});
