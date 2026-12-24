/** 谁是卧底规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。线下投票，不含游戏逻辑。 */
import {
  UNDERCOVER_BLANK_MIN_PLAYERS,
  UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS,
  UNDERCOVER_MAX_PLAYERS,
  UNDERCOVER_MIN_PLAYERS,
  UNDERCOVER_ROLES,
  UNDERCOVER_TIERS,
} from '@game-judge/game-engine/games/undercover/public';

import { defineGameRules } from '@/components/GameRules';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

import { getRolePortrait } from './assets/roleAvatars';
import { UNDERCOVER_ROLE_DESCRIPTIONS } from './room/components/UndercoverRoleCardAdapter';

/** 人数配置：分档表渲染，档位起止由上一档上限递推，与引擎查表同源。 */
function formatUndercoverTiers() {
  let low = UNDERCOVER_MIN_PLAYERS;
  const parts: [string, string][] = [];
  for (const tier of UNDERCOVER_TIERS) {
    parts.push([`${low} 至 ${tier.maxPlayers} 人`, `配置 ${tier.undercover} 名卧底`]);
    low = tier.maxPlayers + 1;
  }
  parts.push(['启用白板', `至少需要 ${UNDERCOVER_BLANK_MIN_PLAYERS} 人，白板替换一名平民。`]);
  return { rows: parts };
}

export const UNDERCOVER_RULES = defineGameRules({
  gameType: 'undercover',
  title: '谁是卧底玩法',
  heading: '描述词语，找出不同的人',
  intro: '平民和卧底拿到相关但不同的词，通过描述寻找线索，再在线下投票选出出局玩家。',
  facts: [
    { label: '人数', value: formatRange(UNDERCOVER_MIN_PLAYERS, UNDERCOVER_MAX_PLAYERS, '人') },
    { label: '白板', value: `${UNDERCOVER_BLANK_MIN_PLAYERS} 人起可开` },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'eye-outline', title: '看词卡', note: ['全员', '确认'] },
        { icon: 'chatbubbles-outline', title: '描述', note: ['随机座位', '先说'] },
        { icon: 'hand-left-outline', title: '投票', note: ['线下', '指人'] },
        { icon: 'person-remove-outline', title: '揭晓', note: ['房主', '确认出局'] },
      ],
      loopFrom: 1,
      loop: ['直到一方获胜'],
    },
    perspectives: [
      {
        title: '平民',
        art: getRolePortrait('civilian'),
        rows: [
          ['goal', '目标', { before: '投出', focus: '全部卧底和白板' }],
          ['knowledge', '知道', '自己的词，不知道是不是平民'],
        ],
      },
      {
        title: '卧底',
        art: getRolePortrait('undercover'),
        rows: [
          ['goal', '目标', { before: '白板出局后，活着的卧底', focus: '不少于平民' }],
          ['knowledge', '知道', '自己的词，不知道是不是卧底'],
        ],
      },
      {
        title: '白板',
        art: getRolePortrait('blank'),
        rows: [
          [
            'goal',
            '目标',
            {
              before: '活到',
              focus: `只剩 ${UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS} 人`,
              after: '，独赢',
            },
          ],
          ['knowledge', '知道', `自己没有词；${UNDERCOVER_BLANK_MIN_PLAYERS} 人起可开`],
        ],
      },
    ],
  },
  sections: [
    {
      title: `${formatChineseCount(UNDERCOVER_ROLES.length)}个身份`,
      items: [
        {
          icon: 'people-outline',
          title: '平民',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.civilian.instruction,
        },
        {
          icon: 'search-outline',
          title: '卧底',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.undercover.instruction,
        },
        {
          icon: 'document-outline',
          title: '白板（可选）',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.blank.instruction,
        },
      ],
    },
    {
      title: '对局流程',
      items: [
        {
          icon: 'eye-outline',
          title: '确认词卡',
          description:
            '每位玩家查看自己的词卡，所有人确认后显示随机首位发言座位，从该玩家起按座位顺序描述。',
        },
        {
          icon: 'chatbubbles-outline',
          title: '描述与投票',
          description: {
            before: '轮流描述自己的词语，',
            focus: '不能直接说出词语本身',
            after: '。大家在线下指人投票。',
          },
        },
        {
          icon: 'person-remove-outline',
          title: '揭晓出局',
          description: {
            steps: [
              '房主选择被投出的玩家并确认揭晓，该玩家立即出局。',
              '继续描述和投票，直到满足获胜条件。',
            ],
          },
        },
        {
          icon: 'refresh-outline',
          title: '重新开始',
          description: {
            ticks: [
              '房主可保留座位和设置，重新分配词语与身份，所有人重新确认词卡。',
              '进行中重开需确认，未结束的对局不计胜负。',
            ],
          },
        },
      ],
    },
    {
      title: '获胜条件',
      items: [
        {
          icon: 'document-outline',
          title: '白板独赢',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.blank.winCondition,
        },
        {
          icon: 'people-outline',
          title: '平民获胜',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.civilian.winCondition,
        },
        {
          icon: 'search-outline',
          title: '卧底获胜',
          description: UNDERCOVER_ROLE_DESCRIPTIONS.undercover.winCondition,
        },
      ],
    },
    {
      title: '人数配置',
      items: [
        {
          icon: 'people-outline',
          title: '卧底与白板',
          description: formatUndercoverTiers(),
        },
      ],
    },
  ],
  notices: ['出局后仍可查看自己的词，但不能继续参与描述和投票。'],
});
