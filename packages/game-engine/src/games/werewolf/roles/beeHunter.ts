import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';

const COPY = defineCopy({
  name: '蜂之狂猎',
  shortName: '蜂',
  description:
    '从第二夜起，每晚可选择两名不同的玩家进行蜂刺；两名狼人：两人同时出局；一名狼人和一名好人：蜂刺无效；两名好人：你永久失去蜂刺技能，并在下一晚尝试发动技能时获知；不能选择自己；不同夜晚可以重复选择同一对玩家；蜂刺无视守护效果',
  skillText: '从第二夜起，每晚可选择两名不同的玩家进行蜂刺',
  triggerText:
    '两名狼人：两人同时出局；一名狼人和一名好人：蜂刺无效；两名好人：你永久失去蜂刺技能，并在下一晚尝试发动技能时获知',
  restrictionText: '不能选择自己；不同夜晚可以重复选择同一对玩家',
  specialText: '蜂刺无视守护效果',
});

export const beeHunter = defineRole({
  id: 'beeHunter',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🐝',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['kill'],
  },
  traits: { faction: 'god', team: 'good' },
  steps: [],
});
