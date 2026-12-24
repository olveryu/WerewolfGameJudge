/** 一眼成对规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。文案数字取自引擎常量。 */
import {
  SPOTMATCH_HAND_SIZES,
  SPOTMATCH_MAX_PLAYERS,
  SPOTMATCH_MIN_PLAYERS,
  SPOTMATCH_SUCCESS_PAUSE_MS,
  SPOTMATCH_SYMBOLS_PER_CARD,
  SPOTMATCH_WRONG_LOCK_MS,
} from '@game-judge/game-engine/games/spotmatch/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { defineGameRules } from '@/components/GameRules';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

const SUCCESS_PAUSE_SECONDS = SPOTMATCH_SUCCESS_PAUSE_MS / 1000;
const WRONG_LOCK_SECONDS = SPOTMATCH_WRONG_LOCK_MS / 1000;

/** 「5、8、10 或 15 张」：可选手牌数，取自引擎的选项表。 */
const HAND_SIZE_TEXT = `${SPOTMATCH_HAND_SIZES.slice(0, -1).join('、')} 或 ${SPOTMATCH_HAND_SIZES.at(-1)} 张`;

export const SPOTMATCH_RULES = defineGameRules({
  gameType: 'spotmatch',
  title: '一眼成对玩法',
  heading: '同时找相同，抢先出完手牌',
  intro: '同时观察桌面公共牌和你的手牌，点击任一张牌上的唯一共同图案。先出完手牌者获胜。',
  facts: [
    { label: '人数', value: formatRange(SPOTMATCH_MIN_PLAYERS, SPOTMATCH_MAX_PLAYERS, '人') },
    { label: '手牌', value: HAND_SIZE_TEXT },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'people-outline', title: '开局', note: ['坐满', '开始'] },
        { icon: 'search-outline', title: '找图', note: ['唯一相同'] },
        { icon: 'hand-left-outline', title: '出牌', note: ['顶牌', '变公共牌'] },
        { icon: 'trophy-outline', title: '出完', note: ['先出完', '赢'] },
      ],
      loopFrom: 1,
      loop: [`误点锁 ${WRONG_LOCK_SECONDS} 秒，`, `出对后停 ${SUCCESS_PAUSE_SECONDS} 秒换牌`],
    },
    perspectives: [
      {
        title: '每位玩家',
        art: 'people-outline',
        rows: [
          ['action', '要做', { before: '点你的顶牌或公共牌上的', focus: '共同图案' }],
          ['condition', '手牌', `每人 ${HAND_SIZE_TEXT}`],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [['skill', '可以', { focus: '设手牌数', after: '，中途中止' }]],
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
          title: '两张牌都能点',
          description: {
            steps: [
              `每张牌恰有${formatChineseCount(SPOTMATCH_SYMBOLS_PER_CARD)}个图案。`,
              `出对后全桌显示绿色匹配与出牌者，暂停 ${SUCCESS_PAUSE_SECONDS} 秒后换牌。`,
              '你的顶牌成为公共牌，剩余减一；其他人的手牌不变。',
            ],
          },
        },
        {
          icon: 'hand-left-outline',
          title: `误点稍等 ${WRONG_LOCK_SECONDS} 秒`,
          description: {
            before: '误点',
            focus: `只锁定自己 ${WRONG_LOCK_SECONDS} 秒`,
            after: '。别人抢先出牌造成旧中央牌失效时，不算误点也不锁定。比赛不限时。',
          },
        },
        {
          icon: 'trophy-outline',
          title: '排名',
          description: {
            rows: [
              ['首位出完', `获胜，展示 ${SUCCESS_PAUSE_SECONDS} 秒成功反馈后显示结果。`],
              ['其他玩家', '按剩余张数排名，同数并列。'],
            ],
          },
        },
      ],
    },
  ],
  notices: [
    '房主可中止比赛。',
    `纯真人对局自然结束且至少正确出一张牌的注册真人，按平台日限获得 ${GAME_COMPLETION_REWARDS.spotmatch.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}。`,
  ],
});
