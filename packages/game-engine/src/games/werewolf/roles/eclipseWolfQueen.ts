import { formatSeat } from '../../../platform/room/formatSeat';
import { defineCopy, renderCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep } from './roleSteps';

const COPY = defineCopy({
  name: '蚀时狼妃',
  shortName: '蚀',
  description:
    '每晚在狼队之前单独睁眼，可选择一名玩家放逐到时间裂隙，可以选择自己；首夜发动技能时尚未与狼队互认；随后与狼队共同睁眼进行袭击；当晚神职对被放逐者使用的技能会反弹至施法者自身；同一晚可以反弹多个技能；成功反弹至少一个技能后，从下一夜起永久失去放逐能力；不能连续两晚放逐同一名玩家；解药可以正常生效，不会被反弹',
  skillText:
    '每晚在狼队之前单独睁眼，可选择一名玩家放逐到时间裂隙，可以选择自己；首夜发动技能时尚未与狼队互认；随后与狼队共同睁眼进行袭击',
  triggerText:
    '当晚神职对被放逐者使用的技能会反弹至施法者自身；同一晚可以反弹多个技能；成功反弹至少一个技能后，从下一夜起永久失去放逐能力',
  restrictionText: '不能连续两晚放逐同一名玩家',
  specialText: '解药可以正常生效，不会被反弹',
  action: '放逐',
  exile: '放逐{seat}到时间裂隙',
});

export const eclipseWolfQueen = defineRole({
  id: 'eclipseWolfQueen',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🌘🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['control'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
  steps: [
    createSingleTargetStep({
      id: 'eclipseWolfQueenShelter',
      roleId: 'eclipseWolfQueen',
      roleName: COPY.name,
      actionName: COPY.action,
      phrase: (seats) => {
        const seat = seats[0];
        return seat === undefined
          ? COPY.action
          : renderCopy(COPY.exile, { seat: formatSeat(seat) });
      },
      skippable: true,
      canTargetSelf: true,
      // Good-team actions that land on the sheltered seat turn back onto their actor.
      selectionEffects: (_context, selection) => ({
        disabledAbilities: [],
        deathEffects: [],
        reflections: [{ seat: selection.landingSeat }],
      }),
    }),
  ],
});
