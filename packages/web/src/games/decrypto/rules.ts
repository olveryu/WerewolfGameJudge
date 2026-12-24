/** 解码战规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。文案数字取自引擎常量。 */
import {
  DECRYPTO_CODE_LENGTH,
  DECRYPTO_FIRST_INTERCEPT_ROUND,
  DECRYPTO_KEYWORD_COUNT,
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_PLAYERS,
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_MIN_PLAYERS,
  DECRYPTO_TEAMS,
} from '@game-judge/game-engine/games/decrypto/public';

import { defineGameRules } from '@/components/GameRules';
import { formatChineseCount, formatChineseNumeral } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

const PLAYER_RANGE = formatRange(DECRYPTO_MIN_PLAYERS, DECRYPTO_MAX_PLAYERS, '人');
const TEAM_COUNT_TEXT = formatChineseCount(DECRYPTO_TEAMS.length);
const KEYWORD_COUNT_TEXT = formatChineseCount(DECRYPTO_KEYWORD_COUNT);
const CODE_LENGTH_TEXT = formatChineseCount(DECRYPTO_CODE_LENGTH);

export const DECRYPTO_RULES = defineGameRules({
  gameType: 'decrypto',
  title: '解码战玩法',
  heading: '传递线索，破解对手密码',
  intro: `${TEAM_COUNT_TEXT}队各有${KEYWORD_COUNT_TEXT}个秘密词。出题人用${CODE_LENGTH_TEXT}条线索编码，队友破解自己的密码，同时尝试拦截对手。`,
  facts: [
    { label: '人数', value: PLAYER_RANGE },
    { label: '最多', value: `${DECRYPTO_MAX_ROUNDS} 轮` },
  ],
  quickStart: {
    flow: {
      nodes: [
        {
          icon: 'create-outline',
          title: '写线索',
          note: ['出题人', `写 ${DECRYPTO_CODE_LENGTH} 条`],
        },
        { icon: 'lock-closed-outline', title: '解码', note: ['猜本队', '密码'] },
        {
          icon: 'locate-outline',
          title: '拦截',
          note: [`第 ${DECRYPTO_FIRST_INTERCEPT_ROUND} 轮`, '起'],
        },
        { icon: 'layers-outline', title: '揭晓', note: ['逐步', '亮对错'] },
      ],
      loopFrom: 0,
      loop: [
        `最多 ${DECRYPTO_MAX_ROUNDS} 轮；`,
        `拦截 ${DECRYPTO_MARK_LIMIT} 次胜，`,
        `误解 ${DECRYPTO_MARK_LIMIT} 次负`,
      ],
    },
    perspectives: [
      {
        title: '出题人',
        art: 'create-outline',
        rows: [
          ['action', '要做', { before: '按密码写 ', focus: `${DECRYPTO_CODE_LENGTH} 条线索` }],
          ['condition', '规则', '队友解码时不说话'],
        ],
      },
      {
        title: '队友',
        art: 'people-outline',
        rows: [
          [
            'action',
            '要做',
            {
              before: '猜本队密码，',
              focus: `第 ${DECRYPTO_FIRST_INTERCEPT_ROUND} 轮起`,
              after: '拦截对手',
            },
          ],
          ['condition', '规则', '每项全队只交一次'],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [['skill', '可以', { before: '每轮推进；加赛时', focus: '逐个判定' }]],
      },
    ],
  },
  sections: [
    {
      title: '一局怎么玩',
      items: [
        {
          icon: 'people-outline',
          title: '分队与词卡',
          description: `${PLAYER_RANGE}分成${TEAM_COUNT_TEXT}队；开始后确认队伍和每队出题人。系统给${TEAM_COUNT_TEXT}队各分配${KEYWORD_COUNT_TEXT}个秘密词。`,
        },
        {
          icon: 'play-outline',
          title: '编码与破解',
          description: {
            steps: [
              `出题人按自己队伍的${KEYWORD_COUNT_TEXT}个词和${CODE_LENGTH_TEXT}位密码写${CODE_LENGTH_TEXT}条线索。`,
              `${TEAM_COUNT_TEXT}队都写好后，线索同时公开。`,
              '队友先猜本队密码。',
              `第${formatChineseNumeral(DECRYPTO_FIRST_INTERCEPT_ROUND)}轮起再猜对手密码（拦截）。`,
              '出题人不参与解码，这时也不能说话或提示。',
              '每项全队只交一次，谁先交算谁的。',
            ],
          },
        },
        {
          icon: 'layers-outline',
          title: '逐步揭晓',
          description: {
            ticks: [
              '双方提交后，先揭晓蓝队、再揭晓紫队：依次亮出对手的拦截、本队的解码和正确密码（第一轮没有拦截），并标出对错。',
              '每轮结束由房主进入下一轮。',
              '随机轮换会在队内轮换出题人，固定模式则整局不变。',
            ],
          },
        },
      ],
    },
    {
      title: '胜负与加赛',
      items: [
        {
          icon: 'trophy-outline',
          title: '达成胜负条件',
          description: {
            rows: [
              ['获胜', `累计成功拦截 ${DECRYPTO_MARK_LIMIT} 次。`],
              ['落败', `累计误解 ${DECRYPTO_MARK_LIMIT} 次。`],
              [
                '改比分差',
                `同队同时达到胜负条件、双方同轮都达到拦截或误解上限，或第 ${DECRYPTO_MAX_ROUNDS} 轮仍无人胜负。`,
              ],
              ['判定顺序', '先比较“拦截数－误解数”，同分再猜词决胜。'],
            ],
          },
        },
        {
          icon: 'help-circle-outline',
          title: '平分加赛',
          description: {
            before: `分差相同则双方提交对手的${KEYWORD_COUNT_TEXT}个词，由房主逐个判定；正确更多的一队获胜，仍相同则`,
            focus: '双方共同获胜',
            after: '。',
          },
        },
      ],
    },
  ],
  notices: [
    `线索应按顺序对应密码中的${CODE_LENGTH_TEXT}个数字。请玩家自行遵守不能直接说出秘密词等桌游规则；应用只检查${CODE_LENGTH_TEXT}条线索均非空。符合真人人数门槛的正常终局才计入奖励和战绩。`,
  ],
});
