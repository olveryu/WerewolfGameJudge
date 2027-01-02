import { formatSeat } from '../../../platform/room/formatSeat';
import { defineCopy, renderCopy } from '../../../platform/steps';
import { defineRole, type WerewolfRoleStepDefinition } from './role';
import {
  createGroupConfirmStep,
  createSingleTargetStep,
  getActingSeat,
  getWolfTeammateRestriction,
} from './roleSteps';

const COPY = defineCopy({
  name: '狼女孩',
  shortName: '孩',
  emoji: '👧🐺',
  description:
    '首夜在狼队之前单独睁眼，必须选择一名非狼队玩家表白；表白时可以提前获知狼队友的座位号，但不知道被表白者是神职还是平民；随后与狼队共同睁眼进行袭击；被表白者被预言家查验时，结果为好人；若对方是平民，则成为狼伴侣，获知你的座位号，不加入狼队，但与狼人共同胜利；若对方是神职，则仅获知自己被表白，仍属于好人阵营；白天发言阶段或投票放逐后，你可以自爆并带走被表白者；若在投票放逐后自爆，本轮投票作废，直接入夜；自爆后，你与被带走的玩家均没有遗言',
  skillText:
    '首夜在狼队之前单独睁眼，必须选择一名非狼队玩家表白；表白时可以提前获知狼队友的座位号，但不知道被表白者是神职还是平民；随后与狼队共同睁眼进行袭击',
  passiveText:
    '被表白者被预言家查验时，结果为好人；若对方是平民，则成为狼伴侣，获知你的座位号，不加入狼队，但与狼人共同胜利；若对方是神职，则仅获知自己被表白，仍属于好人阵营',
  triggerText:
    '白天发言阶段或投票放逐后，你可以自爆并带走被表白者；若在投票放逐后自爆，本轮投票作废，直接入夜',
  specialText: '自爆后，你与被带走的玩家均没有遗言',
  action: '表白',
  confess: '向{seat}表白',
  revealTitle: '表白信息',
  confessedVillager: '你被表白了，狼女孩是：{seat}',
  confessed: '你被表白了',
  notConfessed: '你未被表白',
});

const confessStep: WerewolfRoleStepDefinition = {
  ...createSingleTargetStep({
    id: 'wolfGirlConfess',
    roleId: 'wolfGirl',
    roleName: COPY.name,
    actionName: COPY.action,
    phrase: (seats) => {
      const seat = seats[0];
      return seat === undefined
        ? COPY.action
        : renderCopy(COPY.confess, { seat: formatSeat(seat) });
    },
    skippable: false,
    canTargetSelf: false,
    targetUnavailableReason: getWolfTeammateRestriction,
    selectionEffects: (context, selection) => ({
      disabledAbilities: [],
      deathEffects: [],
      wolfGirlConfessions:
        context.teamOfRole(context.role.roleOf(selection.landingSeat)) === 'wolf'
          ? []
          : [{ actorSeat: getActingSeat(context), targetSeat: selection.landingSeat }],
    }),
  }),
  // She alone is shown the wolves while she chooses whom to confess to.
  wolfPackViewers: 'owner',
};

const confessRevealStep = createGroupConfirmStep({
  id: 'wolfGirlConfessReveal',
  roleName: COPY.name,
  title: COPY.revealTitle,
  content: (context) => {
    const confession = context.facts.wolfGirlConfessions?.find(
      (entry) => entry.targetSeat === context.seat,
    );
    if (confession === undefined) return COPY.notConfessed;
    return context.role.roleOf(confession.targetSeat) === 'villager'
      ? recognizeSeats(COPY.confessedVillager, [confession.actorSeat])
      : COPY.confessed;
  },
});

export const wolfGirl = defineRole({
  id: 'wolfGirl',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: COPY.emoji,
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      trigger: COPY.triggerText,
      special: COPY.specialText,
    },
    tags: ['link'],
  },
  traits: {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
  steps: [confessStep, confessRevealStep],
});
import { recognizeSeats } from './roleSteps';
