import { defineCopy, renderCopy } from '../../../platform/steps';
import { defineRole } from './role';
import { recognizeSeats } from './roleSteps';
import { createViewStep, getActingSeat } from './viewStep';

const COPY = defineCopy({
  name: '隐狼',
  shortName: '隐',
  description:
    '首夜在狼队行动结束后单独睁眼，获知其他狼同伴的座位号，但不知道他们的具体身份；你不与狼队见面，其他狼人不知道你的身份；不参与狼队的共同袭击；预言家查验你时，结果为好人；不能自爆；其他狼人全部出局后，你可以主导袭击',
  skillText: '首夜在狼队行动结束后单独睁眼，获知其他狼同伴的座位号，但不知道他们的具体身份',
  passiveText:
    '你不与狼队见面，其他狼人不知道你的身份；不参与狼队的共同袭击；预言家查验你时，结果为好人',
  restrictionText: '不能自爆',
  specialText: '其他狼人全部出局后，你可以主导袭击',
  stepTitle: '狼同伴确认',
  viewTitle: '狼同伴',
  teammates: '你的狼同伴为：{seats}',
  noTeammates: '无',
  confirmed: '已确认狼同伴',
  seatSeparator: '、',
});

export const hiddenWolf = defineRole({
  id: 'hiddenWolf',
  card: {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '👤🐺',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      passive: COPY.passiveText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['confirm'],
  },
  traits: { faction: 'wolf', team: 'good' },
  steps: [
    createViewStep({
      id: 'hiddenWolfReveal',
      roleId: 'hiddenWolf',
      roleName: COPY.name,
      stepTitle: COPY.stepTitle,
      viewTitle: COPY.viewTitle,
      reviewPhrase: () => COPY.confirmed,
      content: (context) => {
        const seat = getActingSeat(context);
        const teammates = context.state.seatedSeats.filter(
          (otherSeat) =>
            otherSeat !== seat &&
            context.role
              .activeRoleIdsOf(otherSeat)
              .some((roleId) => context.teamOfRole(roleId) === 'wolf'),
        );
        return teammates.length === 0
          ? renderCopy(COPY.teammates, { seats: COPY.noTeammates })
          : recognizeSeats(COPY.teammates, teammates, COPY.seatSeparator);
      },
    }),
  ],
});
