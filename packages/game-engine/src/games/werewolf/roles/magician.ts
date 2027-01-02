import { formatSeat } from '../../../platform/room/formatSeat';
import { defineCopy, renderCopy } from '../../../platform/steps';
import { defineWerewolfStepAudio } from './audio';
import { resolveTargetSelection } from './location';
import type { WerewolfNightFacts } from './role';
import { defineRole } from './role';
import { getRoleAbilityLock } from './roleSteps';

const COPY = defineCopy({
  name: '魔术师',
  shortName: '术',
  emoji: '🎩',
  description:
    '每晚可选择两名玩家交换号码牌，可以选择自己；交换仅在当晚有效；交换后，当晚后续指向其中一人的技能和袭击会转移至另一人；交换不会改变双方的真实身份',
  skillText: '每晚可选择两名玩家交换号码牌，可以选择自己',
  restrictionText: '交换仅在当晚有效',
  specialText: '交换后，当晚后续指向其中一人的技能和袭击会转移至另一人；交换不会改变双方的真实身份',
  stepTitle: '交换',
  prompt: '请选择要交换的两名玩家',
  action: '交换{first}和{second}',
});

export const magician = defineRole({
  id: 'magician',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: COPY.emoji,
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['control'],
  },
  traits: { faction: 'god', team: 'good' },
  steps: [
    {
      id: 'magicianSwap',
      survivesConversion: true,
      title: COPY.stepTitle,
      audio: defineWerewolfStepAudio('magician'),
      actors: (context) =>
        context.state.seatedSeats.filter((seat) =>
          context.role.activeRoleIdsOf(seat).includes('magician'),
        ),
      actions: [
        {
          kind: 'pickSeats',
          stance: 'commit',
          key: 'magicianSwap',
          name: COPY.stepTitle,
          count: { min: 2, max: 2 },
          prompt: COPY.prompt,
          seats: (context) =>
            context.state.seatedSeats.map((seat) => ({ seat, unavailableReason: null })),
          phrase: (seats) => {
            const first = seats[0];
            const second = seats[1];
            if (first === undefined || second === undefined) return COPY.stepTitle;
            return renderCopy(COPY.action, {
              first: formatSeat(first),
              second: formatSeat(second),
            });
          },
          resolve: (context, [firstSeat, secondSeat]) => {
            if (
              firstSeat === undefined ||
              secondSeat === undefined ||
              firstSeat === secondSeat ||
              context.seat === null
            ) {
              throw new Error('[FAIL-FAST] Magician must swap two distinct players');
            }
            const first = resolveTargetSelection(firstSeat, { swap: null });
            const second = resolveTargetSelection(secondSeat, { swap: null });
            const swap = { first: first.landingSeat, second: second.landingSeat };
            const facts: WerewolfNightFacts = {
              selections: [
                { roleId: 'magician', actorSeat: context.seat, ...first },
                { roleId: 'magician', actorSeat: context.seat, ...second },
              ],
              identityChanges: [],
              cardSelections: [],
              disabledAbilities: [],
              deathEffects: [],
              locationSwaps: [swap],
            };
            return { facts };
          },
        },
      ],
      skippable: () => true,
      lock: getRoleAbilityLock,
      reviewSubject: () => COPY.name,
    },
  ],
});
