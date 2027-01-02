import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '守墓人',
  shortName: '墓',
  description: '从第二夜起，每晚可获知上一个白天被投票放逐的玩家是好人还是狼人',
});

export const graveyardKeeper = createPassiveRole(
  'graveyardKeeper',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '⚰️',
    description: COPY.description,
    sections: { skill: COPY.description },
    tags: ['check'],
  },
  {
    faction: 'god',
    team: 'good',
  },
);
