import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '咒狐',
  shortName: '狐',
  description:
    '你属于独立的第三方阵营；你免疫狼人袭击；被预言家查验时，你直接出局，但查验结果仍为好人；当任意其他阵营达成胜利条件时，若你仍然存活，你将窃取胜利，成为唯一的赢家',
  passiveText: '你属于独立的第三方阵营；你免疫狼人袭击',
  triggerText: '被预言家查验时，你直接出局，但查验结果仍为好人',
  winConditionText: '当任意其他阵营达成胜利条件时，若你仍然存活，你将窃取胜利，成为唯一的赢家',
});

export const cursedFox = createPassiveRole(
  'cursedFox',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🦊',
    description: COPY.description,
    sections: {
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      winCondition: COPY.winConditionText,
    },
    tags: ['immune'],
  },
  {
    faction: 'special',
    team: 'third',
    checkReaction: 'targetDeath',
    immunities: ['wolfKill'],
  },
);
