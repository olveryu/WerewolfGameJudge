import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '白狼王',
  shortName: '白',
  description:
    '每晚与狼队共同睁眼进行袭击；白天你可以自爆并带走一名玩家；若你不是因自爆出局，不能带走玩家',
  skillText: '每晚与狼队共同睁眼进行袭击；白天你可以自爆并带走一名玩家',
  restrictionText: '若你不是因自爆出局，不能带走玩家',
});

export const wolfKing = createPassiveRole(
  'wolfKing',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '👑🐺',
    description: COPY.description,
    sections: { skill: COPY.skillText, restriction: COPY.restrictionText },
    tags: ['kill'],
  },
  {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
);
