import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '骑士',
  shortName: '骑',
  description: '白天可翻牌，选择一名玩家进行决斗；若对方是狼人，对方出局；若对方是好人，你出局',
  skillText: '白天可翻牌，选择一名玩家进行决斗',
  triggerText: '若对方是狼人，对方出局；若对方是好人，你出局',
});

export const knight = createPassiveRole(
  'knight',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🗡️',
    description: COPY.description,
    sections: { skill: COPY.skillText, trigger: COPY.triggerText },
    tags: ['kill'],
  },
  { faction: 'god', team: 'good' },
);
