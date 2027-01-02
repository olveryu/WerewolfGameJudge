import { defineCopy } from '../../../platform/steps';
import { createPassiveRole } from './passiveRole';

const COPY = defineCopy({
  name: '愚者',
  shortName: '愚',
  description: '被投票放逐时，你可以翻牌公开身份，免于此次出局；翻牌后，你失去投票权和技能使用权',
  triggerText: '被投票放逐时，你可以翻牌公开身份，免于此次出局',
  restrictionText: '翻牌后，你失去投票权和技能使用权',
});

export const idiot = createPassiveRole(
  'idiot',
  {
    name: COPY.name,
    shortName: COPY.shortName,
    emoji: '🤡',
    description: COPY.description,
    sections: { trigger: COPY.triggerText, restriction: COPY.restrictionText },
    tags: ['survive'],
  },
  { faction: 'god', team: 'good' },
);
