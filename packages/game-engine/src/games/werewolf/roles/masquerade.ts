import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '假面',
  shortName: '假',
  description:
    '从第二夜起，每晚单独睁眼，可查看一名玩家是否在舞池中；你可以赐予一名玩家面具；你与其他狼人互不相认；不参与狼队的共同袭击；你免疫女巫毒药；被赐予面具的玩家在共舞结算时阵营反转，好人视为狼人，狼人视为好人；其他狼人全部出局后，你可以主导袭击',
  skillText: '从第二夜起，每晚单独睁眼，可查看一名玩家是否在舞池中；你可以赐予一名玩家面具',
  passiveText: '你与其他狼人互不相认；不参与狼队的共同袭击；你免疫女巫毒药',
  triggerText: '被赐予面具的玩家在共舞结算时阵营反转，好人视为狼人，狼人视为好人',
  specialText: '其他狼人全部出局后，你可以主导袭击',
});

export const masquerade = createPassiveRole(
  'masquerade',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🎭🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      special: COPY.specialText,
    },
    tags: ['check', 'control', 'immune'],
  },
  {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: false, participatesInWolfVote: false, actsSolo: true },
    immunities: ['poison'],
  },
);
