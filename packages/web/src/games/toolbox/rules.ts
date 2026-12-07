/** 聚会工具用法数据，交给共享 `GameRules` 渲染（用法页与房间说明弹窗）。没有轮次和胜负，不做快速上手。 */
import {
  TOOLBOX_DICE_FACES,
  TOOLBOX_DICE_MAX_COUNT,
  TOOLBOX_DICE_MIN_COUNT,
} from '@game-judge/game-engine/games/toolbox/public';

import toolboxArt from '@/assets/game-art/toolbox.webp';
import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

const DICE_RANGE = formatRange(TOOLBOX_DICE_MIN_COUNT, TOOLBOX_DICE_MAX_COUNT, '颗');

export const TOOLBOX_RULES = defineGameRules({
  gameType: 'toolbox',
  title: '聚会工具用法',
  heading: '摇骰子、看身份，聚会道具随手用',
  intro: '线下聚会时代替实体骰子和身份牌。房主选择工具，房间成员即可使用骰子。',
  cover: toolboxArt,
  facts: [{ label: '骰子', value: DICE_RANGE }],
  quickStart: null,
  sections: [
    {
      title: '怎么用',
      items: [
        {
          icon: 'people-outline',
          title: '参与名单',
          description:
            '进入房间时自动入座。身份未开始时可以离座或重新入座；身份进行中加入的人可以继续使用骰子，结束后可自行入座。',
        },
        {
          icon: 'game-controller-outline',
          title: '骰子',
          description: `房间成员点「骰子」打开自己的骰盅，普通 ${TOOLBOX_DICE_FACES} 面骰 ${DICE_RANGE}。摇好后自己掀开，只有你能看到点数；可以固定部分骰子，再摇时保留它们的点数。`,
        },
        {
          icon: 'albums-outline',
          title: '身份牌',
          description:
            '房主配置身份后开始游戏，系统为已入座者随机分配身份。参与者点「查看身份」，只有自己能看到结果。',
        },
      ],
    },
  ],
  notices: ['本工具不判断胜负，不计战绩和奖励。房主可以结束身份并调整名单和配置；骰子不受影响。'],
});
