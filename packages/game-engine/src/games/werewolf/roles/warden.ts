import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '典狱长',
  shortName: '狱',
  description:
    '首夜与狼队共同睁眼进行袭击，不发动交易；从第二夜起，每晚在狼队之前单独睁眼，选择两名玩家进行交易，可以选择自己；交易双方知道对方的座位号，但不知道对方的身份，各自选择「交易」或「背叛」；交易结束后，与狼队共同进行袭击；你未参与时，双方都选「交易」，两人当晚免疫夜间伤害；你未参与时，双方都选「背叛」，两人互为当晚的技能目标；你未参与时，若双方选择不同，选「交易」的玩家出局；每名玩家整局只能参与一次交易；你参与交易时，若双方选择相同，你出局；你参与交易时，若双方选择不同，对方出局',
  skillText:
    '首夜与狼队共同睁眼进行袭击，不发动交易；从第二夜起，每晚在狼队之前单独睁眼，选择两名玩家进行交易，可以选择自己；交易双方知道对方的座位号，但不知道对方的身份，各自选择「交易」或「背叛」；交易结束后，与狼队共同进行袭击',
  triggerText:
    '你未参与时，双方都选「交易」，两人当晚免疫夜间伤害；你未参与时，双方都选「背叛」，两人互为当晚的技能目标；你未参与时，若双方选择不同，选「交易」的玩家出局',
  restrictionText: '每名玩家整局只能参与一次交易',
  specialText: '你参与交易时，若双方选择相同，你出局；你参与交易时，若双方选择不同，对方出局',
});

export const warden = createPassiveRole(
  'warden',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '⛓️',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
      special: COPY.specialText,
    },
    tags: ['kill', 'control'],
  },
  {
    faction: 'wolf',
    team: 'wolf',
    recognition: { canSeeWolves: true, participatesInWolfVote: true },
  },
);
