/** 猜猜我是谁规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_MAX_PLAYERS,
  FOREHEAD_MIN_PLAYERS,
  FOREHEAD_THEMES,
} from '@game-judge/game-engine/games/forehead/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { defineGameRules } from '@/components/GameRules';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { nameForeheadThemes } from '@/games/forehead/model/themes';
import { formatRange } from '@/utils/formatRange';

const PLAYERS_TEXT = formatRange(FOREHEAD_MIN_PLAYERS, FOREHEAD_MAX_PLAYERS, '人');

export const FOREHEAD_RULES = defineGameRules({
  gameType: 'forehead',
  title: '猜猜我是谁玩法',
  heading: '看别人的牌，问出自己是谁',
  intro:
    '每人抽到一张身份牌，只有自己看不见。轮流向大家提是非问题，从自己的候选牌里把它找出来，罚签最少的猜中者获胜。',
  facts: [
    { label: '人数', value: PLAYERS_TEXT },
    { label: '词库', value: nameForeheadThemes(FOREHEAD_THEMES) },
    { label: '候选牌', value: `每人 ${FOREHEAD_CANDIDATE_COUNT} 张` },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'people-outline', title: '发牌', note: ['每人一张', '自己不看'] },
        { icon: 'chatbubble-ellipses-outline', title: '提问', note: ['轮到就问', '加一罚签'] },
        { icon: 'help-circle-outline', title: '选择', note: ['猜一个', '或不猜'] },
        { icon: 'trophy-outline', title: '终局', note: ['罚签最少', '赢'] },
      ],
      loopFrom: 1,
      loop: ['轮流行动，猜中的人不再轮到，', '直到没有人还在猜'],
    },
    perspectives: [
      {
        title: '轮到你',
        art: 'person-outline',
        rows: [
          ['action', '开始', { before: '自动 +1 罚签，直接问', focus: '一个是非问题' }],
          ['action', '然后', '选「猜一个」或「本轮不猜」'],
          ['caution', '猜错', '再 +1 罚签，那张牌锁定，回合结束'],
        ],
      },
      {
        title: '其他人',
        art: 'people-outline',
        rows: [
          ['action', '要做', { before: '当面如实回答', focus: '「是」或「不是」' }],
          ['caution', '不要', '说出或暗示别人的身份'],
        ],
      },
      {
        title: '房主',
        art: 'shield-checkmark-outline',
        rows: [
          ['action', '开局', { before: '选', focus: '一个或几个词库' }],
          ['skill', '可以', '跳过当前回合、移出玩家、重新开始'],
        ],
      },
    ],
  },
  sections: [
    {
      title: '目标与保密',
      items: [
        {
          icon: 'eye-outline',
          title: '你看得见别人的牌',
          description: {
            before: `房主选一个或几个词库，几个词库的牌混在一起抽，每人一张身份。你的屏幕显示其他人的身份和 ${FOREHEAD_CANDIDATE_COUNT} 张候选牌，`,
            focus: '其中一张是你自己',
            after: '。先别把手机给别人看，也别说出别人的牌。',
          },
        },
        {
          icon: 'people-outline',
          title: '坐满开局',
          description: `${PLAYERS_TEXT}同桌，坐满全部座位后由房主开始，随机一人先行动。`,
        },
      ],
    },
    {
      title: '轮到你时',
      items: [
        {
          icon: 'chatbubble-ellipses-outline',
          title: '问一个是非问题',
          description: {
            steps: [
              '一轮到你就自动 +1 罚签，算作已问，不用点按钮。',
              '直接开口问，比如「我会飞吗？」大家当面回答，App 不记录问题和答案。',
            ],
          },
        },
        {
          icon: 'help-circle-outline',
          title: '猜一个，或本轮不猜',
          description: {
            ticks: [
              '点「猜一个」，选一张牌再确认。',
              '猜中即完成，不再加罚签。',
              '猜错再加 1 枚罚签，那张牌本局不能再选。',
              '没把握就点「本轮不猜」。',
              '选完就轮到下一个人。',
            ],
          },
        },
        {
          icon: 'hand-left-outline',
          title: '点牌排除',
          description:
            '不猜的时候点一张候选牌就能划掉，再点恢复。随时可以整理，只有你看得见，不加罚签。',
        },
      ],
    },
    {
      title: '费用与排名',
      items: [
        {
          icon: 'trophy-outline',
          title: '罚签越少越靠前',
          description: {
            ticks: [
              '每轮到一次算 1 枚罚签，每猜错一次再算 1 枚罚签。',
              '只有猜中的人上榜，总数从少到多排名。',
              '同数并列，并列第 1 都算获胜。',
            ],
          },
        },
        {
          icon: 'flag-outline',
          title: '所有人都结束才揭晓',
          description: {
            ticks: [
              '没有时间和圈数限制。',
              '还在猜的人继续轮流，直到每个人都猜中、认输或退出。',
              '没有任何人猜中时本局作废，直接回到大厅。',
            ],
          },
        },
      ],
    },
    {
      title: '认输、房主操作和奖励',
      items: [
        {
          icon: 'hand-left-outline',
          title: '认输',
          description: {
            ticks: [
              '在「工具」里随时可以认输：本局不再猜牌，也不参加排名，仍要帮大家回答。',
              '自己的身份到终局才揭晓。',
            ],
          },
        },
        {
          icon: 'shield-checkmark-outline',
          title: '房主操作',
          description: {
            ticks: [
              '房主可以跳过当前玩家的回合，保留本回合已记的 1 枚罚签。',
              '可以把玩家移出座位，被移出的人转为旁观。',
              '也可以中途重新开始，本局作废。',
            ],
          },
        },
        {
          icon: 'gift-outline',
          title: '奖励',
          description: `在本局猜过牌的注册玩家，结束后获得 ${GAME_COMPLETION_REWARDS.forehead.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}。有测试席的局是测试局，不计战绩和奖励。`,
        },
      ],
    },
  ],
  notices: ['题目和回答都在桌边说，App 只记录轮到的次数、猜牌结果和名次。'],
});
