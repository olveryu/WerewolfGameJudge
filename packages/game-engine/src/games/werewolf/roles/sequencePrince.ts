import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '定序王子',
  shortName: '序',
  description:
    '每个白天的第一次放逐投票结束后，你可以翻牌发动技能；本次投票结果作废，所有人回到投票前重新投票；重新投票前，你可以额外发言一次；整局限用一次',
  skillText: '每个白天的第一次放逐投票结束后，你可以翻牌发动技能',
  triggerText: '本次投票结果作废，所有人回到投票前重新投票；重新投票前，你可以额外发言一次',
  restrictionText: '整局限用一次',
});

export const sequencePrince = createPassiveRole(
  'sequencePrince',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '⏮️',
    description: COPY.description,
    sections: {
      skill: COPY.skillText,
      trigger: COPY.triggerText,
      restriction: COPY.restrictionText,
    },
    tags: ['control'],
  },
  {
    faction: 'god',
    team: 'good',
  },
);
