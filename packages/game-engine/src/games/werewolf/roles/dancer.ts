import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '舞者',
  shortName: '舞',
  description:
    '从第二夜起，每晚必须选择三名玩家进入舞池共舞，可以选择自己；你免疫女巫毒药；若你亲自参与共舞，舞池中的三名玩家当晚均免疫狼人袭击；若你未参与共舞，舞池中的玩家不会获得该保护；共舞结算时，第三方按好人处理；两名好人和一名狼人：狼人出局；两名狼人和一名好人：好人出局；三人判定结果相同：无人因共舞出局',
  skillText: '从第二夜起，每晚必须选择三名玩家进入舞池共舞，可以选择自己',
  passiveText:
    '你免疫女巫毒药；若你亲自参与共舞，舞池中的三名玩家当晚均免疫狼人袭击；若你未参与共舞，舞池中的玩家不会获得该保护',
  triggerText:
    '共舞结算时，第三方按好人处理；两名好人和一名狼人：狼人出局；两名狼人和一名好人：好人出局；三人判定结果相同：无人因共舞出局',
});

export const dancer = createPassiveRole(
  'dancer',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '💃',
    description: COPY.description,
    sections: { skill: COPY.skillText, passive: COPY.passiveText, trigger: COPY.triggerText },
    tags: ['kill', 'protect', 'immune'],
  },
  {
    faction: 'god',
    team: 'good',
    immunities: ['poison'],
  },
);
