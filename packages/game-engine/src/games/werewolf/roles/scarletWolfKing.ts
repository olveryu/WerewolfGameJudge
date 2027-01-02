import { defineCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { createSingleTargetStep, getActingSeat } from './roleSteps';

const COPY = defineCopy({
  name: '猩红狼王',
  shortName: '猩',
  description:
    '每晚在狼队行动结束后单独睁眼，必须选择一名玩家成为猩红之子，可以选择自己；你与普通狼人互不相认；不参与狼队的共同袭击；猩红之子会在白天公开；猩红之子被神职技能选中时，于当晚出局；你出局时，所有猩红之子随之出局；整局最多附着三名猩红之子；不能自爆；其他狼人全部出局后，你可以主导袭击',
  skillText: '每晚在狼队行动结束后单独睁眼，必须选择一名玩家成为猩红之子，可以选择自己',
  passiveText: '你与普通狼人互不相认；不参与狼队的共同袭击',
  triggerText:
    '猩红之子会在白天公开；猩红之子被神职技能选中时，于当晚出局；你出局时，所有猩红之子随之出局',
  restrictionText: '整局最多附着三名猩红之子；不能自爆',
  specialText: '其他狼人全部出局后，你可以主导袭击',
  action: '附着猩红之子',
  announcementTitle: '猩红之子',
  announcementTarget: '猩红之子：{seat}',
});

export const scarletWolfKing = defineRole({
  id: 'scarletWolfKing',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🩸🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['control', 'link'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: false, participatesInWolfVote: false },
  },
  announcement: {
    timing: 'beforeSheriff',
    title: COPY.announcementTitle,
    targetMessage: COPY.announcementTarget,
    emptyMessage: '',
    omitWhenEmpty: true,
  },
  steps: [
    createSingleTargetStep({
      id: 'scarletWolfKingMark',
      roleId: 'scarletWolfKing',
      roleName: COPY.name,
      actionName: COPY.action,
      skippable: false,
      canTargetSelf: true,
      selectionEffects: (context, selection) => {
        const actorSeat = getActingSeat(context);
        return {
          disabledAbilities: [],
          deathEffects:
            actorSeat === selection.landingSeat
              ? []
              : [
                  {
                    kind: 'link',
                    source: actorSeat,
                    from: actorSeat,
                    to: selection.landingSeat,
                    cause: 'scarletLink',
                    isMutual: false,
                    bypassSurvival: true,
                  },
                ],
        };
      },
    }),
  ],
});
