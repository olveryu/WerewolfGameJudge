/** 聚会工具用法数据，交给共享 `GameRules` 渲染（用法页与房间说明弹窗）。没有轮次和胜负，不做快速上手。 */
import {
  TOOLBOX_DICE_FACES,
  TOOLBOX_DICE_MAX_COUNT,
  TOOLBOX_DICE_MIN_COUNT,
  type ToolboxConfig,
} from '@game-judge/game-engine/games/toolbox/public';

import { defineGameRules, type GameRulesDoc, type RuleItem } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

const DICE_RANGE = formatRange(TOOLBOX_DICE_MIN_COUNT, TOOLBOX_DICE_MAX_COUNT, '颗');

const participants: RuleItem = {
  icon: 'people-outline',
  title: '参与名单',
  description:
    '进入房间时自动入座。身份未开始时可以离座或重新入座；身份进行中加入的人，结束后可自行入座。',
};
const dice: RuleItem = {
  icon: 'game-controller-outline',
  title: '骰子',
  description: {
    before: `房间成员点「骰子」打开自己的骰盅，普通 ${TOOLBOX_DICE_FACES} 面骰 ${DICE_RANGE}。摇好后自己掀开，`,
    focus: '只有你能看到点数',
    after: '；可以固定部分骰子，再摇时保留它们的点数。',
  },
};
const identity: RuleItem = {
  icon: 'albums-outline',
  title: '身份牌',
  description: {
    before: '房主配置身份后开始游戏，系统为',
    focus: '已入座者',
    after: '随机分配身份。参与者点「查看身份」，只有自己能看到结果。',
  },
};
const NO_SCORING = '本工具不判断胜负，不计战绩和奖励。';
const END_IDENTITY = '房主可以结束身份并调整名单和配置。';

export const TOOLBOX_RULES = defineGameRules({
  gameType: 'toolbox',
  title: '聚会工具用法',
  heading: '摇骰子、看身份，聚会道具随手用',
  intro: '房主可以单独或同时开启骰子和身份牌。只在开启骰子时，房间成员才能使用骰盅。',
  facts: [{ label: '骰子', value: DICE_RANGE }],
  quickStart: null,
  sections: [
    {
      title: '怎么用',
      items: [participants, dice, identity],
    },
  ],
  notices: [NO_SCORING, `${END_IDENTITY}已开启的骰子不受影响。`],
});

/** A room explains only the tools the host enabled. */
export function toolboxRoomRules(config: ToolboxConfig): GameRulesDoc {
  const items: RuleItem[] = [];
  const hasDice = config.tools.includes('dice');
  const hasIdentity = config.tools.includes('identity');
  if (hasDice) items.push(dice);
  if (hasIdentity) items.push(participants, identity);
  if (!items.length)
    items.push({
      icon: 'albums-outline',
      title: '尚未选择工具',
      description: '请房主在房间设置中选择工具。',
    });
  return {
    ...TOOLBOX_RULES,
    heading: '本局工具',
    intro: config.tools.length ? '使用房主已开启的工具。' : '等待房主配置。',
    facts: [{ label: '已开启', value: `${config.tools.length} 项` }],
    sections: [{ title: '怎么用', items }],
    notices: [NO_SCORING, ...(hasIdentity ? [END_IDENTITY] : [])],
  };
}
