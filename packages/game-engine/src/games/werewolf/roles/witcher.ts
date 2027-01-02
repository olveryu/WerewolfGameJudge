import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '猎魔人',
  shortName: '魔',
  description:
    '从第二夜起，每晚可选择一名玩家进行狩猎；你免疫女巫毒药；若对方是狼人，对方次日出局；若对方是好人，你次日出局',
  skillText: '从第二夜起，每晚可选择一名玩家进行狩猎',
  passiveText: '你免疫女巫毒药',
  triggerText: '若对方是狼人，对方次日出局；若对方是好人，你次日出局',
});

export const witcher = createPassiveRole(
  'witcher',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🔪',
    description: COPY.description,
    sections: { skill: COPY.skillText, passive: COPY.passiveText, trigger: COPY.triggerText },
    tags: ['kill', 'immune'],
  },
  {
    faction: 'god',
    team: 'good',
    immunities: ['poison'],
  },
);
