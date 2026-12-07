/** 秘密希特勒规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。 */
import {
  SECRETHITLER_ELECTION_FAILURE_LIMIT,
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES,
  SECRETHITLER_LEGISLATIVE_HAND_SIZE,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
  SECRETHITLER_VETO_FASCIST_POLICIES,
} from '@game-judge/game-engine/games/secrethitler/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import secrethitlerArt from '@/assets/game-art/secrethitler.webp';
import { defineGameRules } from '@/components/GameRules';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

import { getRolePortrait } from './assets/roleAvatars';
import {
  SECRETHITLER_LARGE_TABLE_TEXT,
  SECRETHITLER_ROLE_DETAILS,
  SECRETHITLER_SMALL_TABLE_TEXT,
} from './components/SecrethitlerRoleCardAdapter';

const PLAYER_RANGE = formatRange(SECRETHITLER_MIN_PLAYERS, SECRETHITLER_MAX_PLAYERS, '人');
/** The chancellor's hand: the president's draw minus the one policy the president discards. */
const CHANCELLOR_HAND_SIZE = SECRETHITLER_LEGISLATIVE_HAND_SIZE - 1;
const LIBERAL_WIN_TEXT = formatChineseCount(SECRETHITLER_LIBERAL_POLICIES_TO_WIN);
const FASCIST_WIN_TEXT = formatChineseCount(SECRETHITLER_FASCIST_POLICIES_TO_WIN);
const HITLER_ELECTION_TEXT = formatChineseCount(SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES);

export const SECRETHITLER_RULES = defineGameRules({
  gameType: 'secrethitler',
  title: '秘密希特勒玩法',
  heading: '隐藏阵营玩家选举政府并秘密施行政策',
  intro: `${formatRange(SECRETHITLER_MIN_PLAYERS, SECRETHITLER_MAX_PLAYERS, '名玩家')}分属自由派或法西斯阵营。自由派要推动${LIBERAL_WIN_TEXT}项自由派政策或处决希特勒；法西斯要推动${FASCIST_WIN_TEXT}项法西斯政策，或在法西斯政策达到${HITLER_ELECTION_TEXT}项后让希特勒当选总理。`,
  cover: secrethitlerArt,
  facts: [{ label: '人数', value: PLAYER_RANGE }],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'moon-outline', title: '首夜', note: ['按阵营', '认人'] },
        { icon: 'checkbox-outline', title: '选举', note: ['总统', '提名总理'] },
        { icon: 'document-text-outline', title: '立法', note: ['弃一张', '施行一张'] },
        { icon: 'flash-outline', title: '权力', note: ['法西斯', '政策给权'] },
      ],
      loopFrom: 1,
      loop: [
        '直到一方达成目标；',
        `连续 ${SECRETHITLER_ELECTION_FAILURE_LIMIT} 次选举失败自动施行顶牌`,
      ],
    },
    perspectives: [
      {
        title: '自由派',
        art: getRolePortrait('liberal'),
        rows: [
          ['目标', `施行 ${SECRETHITLER_LIBERAL_POLICIES_TO_WIN} 张自由派政策，或处决希特勒`],
          ['知道', '只知道自己'],
        ],
      },
      {
        title: '法西斯',
        art: getRolePortrait('fascist'),
        rows: [
          [
            '目标',
            `施行 ${SECRETHITLER_FASCIST_POLICIES_TO_WIN} 张法西斯政策，或 ${SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES} 张后让希特勒当选总理`,
          ],
          [
            '知道',
            `${SECRETHITLER_SMALL_TABLE_TEXT}与希特勒互认；${SECRETHITLER_LARGE_TABLE_TEXT}认识队友和希特勒`,
          ],
        ],
      },
      {
        title: '希特勒',
        art: getRolePortrait('hitler'),
        rows: [
          ['目标', '同法西斯'],
          [
            '知道',
            `${SECRETHITLER_SMALL_TABLE_TEXT}认识法西斯；${SECRETHITLER_LARGE_TABLE_TEXT}谁也不知道`,
          ],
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
          description: `房间人数为 ${PLAYER_RANGE}。每位玩家查看自己的身份；首夜按阵营私下查看获准知道的队友座位，之后开始选举。`,
        },
        {
          icon: 'play-outline',
          title: '选举与立法',
          description: `总统提名总理，全体存活玩家提交赞成 / 反对票。公投结算后同时公开每人选票；暗投只公布赞成 / 反对票数。政府通过后，总统秘密弃置一张政策，再由总理秘密施行一张。被否决的政府会增加选举失败次数；连续${formatChineseCount(SECRETHITLER_ELECTION_FAILURE_LIMIT)}次选举失败时，自动施行牌堆顶政策。`,
        },
        {
          icon: 'hand-left-outline',
          title: '否决权',
          description: `法西斯政策达到${formatChineseCount(SECRETHITLER_VETO_FASCIST_POLICIES)}项后，总理可提议否决手上的${formatChineseCount(CHANCELLOR_HAND_SIZE)}张政策；总统同意才生效，${formatChineseCount(CHANCELLOR_HAND_SIZE)}张都弃置，选举失败次数加一。总统拒绝时，总理必须施行其中一张，本届不能再提否决。`,
        },
        {
          icon: 'eye-outline',
          title: '政策权力',
          description:
            '法西斯政策轨道可能授予调查、特别选举、处决或政策预览权力。每项行动由当前总统执行；调查结果和政策手牌只对获准玩家可见。',
        },
        {
          icon: 'shield-checkmark-outline',
          title: '阵营目标',
          description: `自由派施行${LIBERAL_WIN_TEXT}项自由派政策，或处决希特勒即可获胜。法西斯施行${FASCIST_WIN_TEXT}项法西斯政策，或让希特勒在法西斯政策达到${HITLER_ELECTION_TEXT}项后当选总理即可获胜。`,
        },
      ],
    },
    {
      title: '身份与首夜信息',
      items: SECRETHITLER_ROLE_DETAILS.map((role) => ({
        icon: 'people-outline' as const,
        title: role.name,
        description: role.guideDescription,
      })),
    },
  ],
  notices: [
    `正常终局后，所有角色与对局记录会公开。符合结算条件的真人参与者获得 ${GAME_COMPLETION_REWARDS.secrethitler.xpEarned} 经验和 ${GAME_PACK_REWARD_TEXT}；个人战绩按开局阵营累计胜场。`,
  ],
});
