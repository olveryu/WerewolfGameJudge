import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '血月使徒',
  shortName: '血',
  description:
    '每晚与狼队共同睁眼进行袭击；你自爆后的当晚，好人阵营的所有技能被封印；若你是最后一名狼人且被投票放逐，你可以存活至次日天亮后再出局',
  skillText: '每晚与狼队共同睁眼进行袭击',
  triggerText: '你自爆后的当晚，好人阵营的所有技能被封印',
  specialText: '若你是最后一名狼人且被投票放逐，你可以存活至次日天亮后再出局',
});

export const bloodMoon = createPassiveRole(
  'bloodMoon',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🩸',
    description: COPY.description,
    sections: { skill: COPY.skillText, trigger: COPY.triggerText, special: COPY.specialText },
    tags: ['control'],
  },
  {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
);
