/** 画里有话规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_MIN_PLAYERS,
} from '@game-judge/game-engine/games/drawbluff/public';

import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

export const DRAWBLUFF_RULES = defineGameRules({
  gameType: 'drawbluff',
  title: '画里有话玩法',
  heading: '画出秘密题目，编造答案骗过大家',
  intro: '每人选一个秘密题目并同时作画，再为每幅画编假答案并找出真题。得分最高者获胜。',
  // TODO(art): 封面定稿后改为 `@/assets/game-art/drawbluff.webp`（与首页卡片 artUrl 同一文件）。
  cover: null,
  facts: [
    {
      label: '人数',
      value: formatRange(DRAWBLUFF_MIN_PLAYERS, DRAWBLUFF_MAX_PLAYERS, '人'),
    },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'people-outline', title: '开局', note: ['坐满', '开始'] },
        { icon: 'play-outline', title: '作画', note: ['三选一', '同时画题'] },
        { icon: 'flag-outline', title: '猜画', note: ['编假答案', '选择真题'] },
        { icon: 'trophy-outline', title: '结算', note: ['揭晓得分'] },
      ],
      loopFrom: 1,
      loop: ['逐张揭晓', '直到画完'],
    },
    perspectives: [
      {
        title: '每位玩家',
        art: 'people-outline',
        rows: [
          ['作画', '从三个候选词中选择一个并画出来'],
          ['猜画', '为别人的画编假答案并选出真题'],
        ],
      },
    ],
  },
  sections: [
    {
      title: '一局怎么玩',
      items: [
        {
          icon: 'people-outline',
          title: '坐满开局',
          description: '房主创建房间后，玩家入座坐满全部座位，房主开始游戏。',
        },
        {
          icon: 'play-outline',
          title: '作画与猜答',
          description:
            '每人从三个不同的候选词中选一个，大家同时作画，之后按座位顺序展示。非画手各编一个假答案，再从所有选项中选出真题；不能选择自己的答案。',
        },
        {
          icon: 'trophy-outline',
          title: '得分与揭晓',
          description:
            '猜对得 1000 分，画手每被猜对一次得 1000 分，假答案每骗到一人得 500 分。连续猜对从第二次起额外得分，每次增加 250 分，最多额外 1000 分。',
        },
      ],
    },
  ],
  notices: ['每个阶段不限时，所有应行动玩家完成后继续；揭晓后由房主推进。得分相同并列排名。'],
});
