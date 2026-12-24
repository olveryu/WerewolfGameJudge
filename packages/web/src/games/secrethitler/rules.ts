/** 秘密希特勒规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。 */
import {
  SECRETHITLER_CHANCELLOR_HAND_SIZE,
  SECRETHITLER_ELECTION_FAILURE_LIMIT,
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES,
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS,
  SECRETHITLER_LEGISLATIVE_HAND_SIZE,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
  type SecrethitlerConfig,
} from '@game-judge/game-engine/games/secrethitler/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { defineGameRules, type RuleSection } from '@/components/GameRules';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

import { getRolePortrait } from './assets/roleAvatars';
import {
  SECRETHITLER_LARGE_TABLE_TEXT,
  SECRETHITLER_ROLE_DETAILS,
  SECRETHITLER_SMALL_TABLE_TEXT,
} from './components/SecrethitlerRoleCardAdapter';
import {
  CHAOS_RULE,
  ELECTION_RULE,
  LIBERAL_RULE,
  policyGuideRows,
  policyPlan,
  POWER_RULES,
  VETO_RULE,
} from './policyPlan';
import { formatSecrethitlerVoteMode } from './room/secrethitlerPresentation';

const PLAYER_RANGE = formatRange(SECRETHITLER_MIN_PLAYERS, SECRETHITLER_MAX_PLAYERS, '人');
const LIBERAL_WIN_TEXT = formatChineseCount(SECRETHITLER_LIBERAL_POLICIES_TO_WIN);
const FASCIST_WIN_TEXT = formatChineseCount(SECRETHITLER_FASCIST_POLICIES_TO_WIN);
const HITLER_ELECTION_TEXT = formatChineseCount(SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES);

/** Explain just the printed board in the current public room configuration. */
export function secrethitlerRoomRules(config: SecrethitlerConfig): RuleSection {
  return {
    title: `${config.numberOfPlayers} 人局 · ${formatSecrethitlerVoteMode(config.voteMode)}`,
    items: [
      {
        icon: 'moon-outline',
        title: '首夜互认',
        description:
          config.numberOfPlayers <= SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS
            ? '普通法西斯与希特勒互认。'
            : '普通法西斯彼此认识，也知道希特勒是谁。希特勒不知道其他法西斯是谁。',
      },
      { icon: 'shield-checkmark-outline', title: '自由派政策', description: LIBERAL_RULE },
      ...policyPlan(config.numberOfPlayers, 'fascist').map(({ number, focus, instructions }) => ({
        icon: 'document-text-outline' as const,
        title: `法西斯政策 ${number} · ${focus}`,
        description: { ticks: instructions },
      })),
      { icon: 'warning-outline', title: '混乱', description: CHAOS_RULE },
    ],
  };
}

export const SECRETHITLER_RULES = defineGameRules({
  gameType: 'secrethitler',
  title: '秘密希特勒玩法',
  heading: '隐藏阵营玩家选举政府并秘密施行政策',
  intro: `${formatRange(SECRETHITLER_MIN_PLAYERS, SECRETHITLER_MAX_PLAYERS, '名玩家')}分属自由派或法西斯阵营。自由派要推动${LIBERAL_WIN_TEXT}项自由派政策或处决希特勒；法西斯要推动${FASCIST_WIN_TEXT}项法西斯政策，或在法西斯政策达到${HITLER_ELECTION_TEXT}项后让希特勒当选总理。`,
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
          [
            'goal',
            '目标',
            {
              before: '施行 ',
              focus: `${SECRETHITLER_LIBERAL_POLICIES_TO_WIN} 张自由派政策`,
              after: '，或处决希特勒',
            },
          ],
          ['knowledge', '知道', '只知道自己'],
        ],
      },
      {
        title: '法西斯',
        art: getRolePortrait('fascist'),
        rows: [
          [
            'goal',
            '目标',
            {
              before: '施行 ',
              focus: `${SECRETHITLER_FASCIST_POLICIES_TO_WIN} 张法西斯政策`,
              after: `，或 ${SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES} 张后让希特勒当选总理`,
            },
          ],
          [
            'knowledge',
            '知道',
            `${SECRETHITLER_SMALL_TABLE_TEXT}与希特勒互认；${SECRETHITLER_LARGE_TABLE_TEXT}认识队友和希特勒`,
          ],
        ],
      },
      {
        title: '希特勒',
        art: getRolePortrait('hitler'),
        rows: [
          ['goal', '目标', '同法西斯'],
          [
            'knowledge',
            '知道',
            {
              before: `${SECRETHITLER_SMALL_TABLE_TEXT}认识法西斯；${SECRETHITLER_LARGE_TABLE_TEXT}`,
              focus: '谁也不知道',
            },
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
          description: {
            before: `房间人数为 ${PLAYER_RANGE}。每位玩家查看自己的身份；首夜按阵营私下查看`,
            focus: '获准知道的队友座位',
            after: '，之后开始选举。',
          },
        },
        {
          icon: 'play-outline',
          title: '选举与立法',
          description: {
            steps: [
              '总统提名总理，全体存活玩家投票，赞成多于反对才通过。公投同时公开每人选票；暗投只公布票数。',
              `政府通过且未触发胜利时，总统从 ${SECRETHITLER_LEGISLATIVE_HAND_SIZE} 张政策中秘密弃置一张。`,
              `总理从剩下的 ${SECRETHITLER_CHANCELLOR_HAND_SIZE} 张中选一张施行。`,
            ],
          },
        },
        {
          icon: 'hand-left-outline',
          title: '否决权',
          description: { rows: VETO_RULE },
        },
        {
          icon: 'warning-outline',
          title: '混乱',
          description: {
            before: `政府未通过，选举失败次数加一。达到 ${SECRETHITLER_ELECTION_FAILURE_LIMIT} 次时自动施行牌堆顶政策，计数清零。`,
            focus: CHAOS_RULE,
          },
        },
        {
          icon: 'shield-checkmark-outline',
          title: '阵营目标',
          description: {
            rows: [
              ['自由派', `施行${LIBERAL_WIN_TEXT}项自由派政策，或处决希特勒即可获胜。`],
              [
                '法西斯',
                `施行${FASCIST_WIN_TEXT}项法西斯政策，或让希特勒在法西斯政策达到${HITLER_ELECTION_TEXT}项后当选总理即可获胜。`,
              ],
            ],
          },
        },
      ],
    },
    {
      title: '两条政策轨道',
      items: [
        { icon: 'shield-checkmark-outline', title: '自由派政策', description: LIBERAL_RULE },
        {
          icon: 'flag-outline',
          title: '法西斯政策 · 当选胜利',
          description: { focus: ELECTION_RULE },
        },
        ...policyGuideRows(),
      ],
    },
    {
      title: '正常施行法西斯政策后 · 总统怎么做',
      items: POWER_RULES,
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
