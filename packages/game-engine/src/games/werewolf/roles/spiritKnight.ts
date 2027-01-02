import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';
import type { WerewolfRoleStepContext } from './role';

const COPY = defineCopy({
  name: '恶灵骑士',
  shortName: '灵',
  description:
    '每晚与狼队共同睁眼进行袭击；你永久免疫夜间伤害；非狼人阵营的玩家查验你时，查验者受到反伤，次日出局；女巫对你使用毒药时，女巫受到反伤，次日出局；不能自爆',
  skillText: '每晚与狼队共同睁眼进行袭击',
  passiveText: '你永久免疫夜间伤害',
  triggerText:
    '非狼人阵营的玩家查验你时，查验者受到反伤，次日出局；女巫对你使用毒药时，女巫受到反伤，次日出局',
  restrictionText: '不能自爆',
});

export const spiritKnight = createPassiveRole(
  'spiritKnight',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '⚔️',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
    },
    tags: ['immune', 'link'],
  },
  {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
    wolfKillTargetForbidden: true,
    checkReaction: 'reflect',
    immunities: ['nightDamage'],
  },
  (_context: WerewolfRoleStepContext, seat) => [
    { kind: 'reflect', seat, against: ['poison', 'checkDeath'] },
  ],
);
