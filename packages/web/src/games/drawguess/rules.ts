/** 你画我猜规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。文案数字全部取自引擎常量。 */
import {
  DRAWGUESS_ALL_GUESSED_REMAINING_SECONDS,
  DRAWGUESS_DRAWER_FLAT_AFTER_FIRST,
  DRAWGUESS_DRAWER_ROUND_CAP,
  DRAWGUESS_DRAWING_DURATION_SECONDS,
  DRAWGUESS_FIRST_GUESS_REMAINING_CAP_SECONDS,
  DRAWGUESS_GUESS_BASE_SCORE,
  DRAWGUESS_GUESS_SPEED_BONUS_MAX,
  DRAWGUESS_HINT_REVEAL_INTERVAL_SECONDS,
  DRAWGUESS_MAX_PLAYERS,
  DRAWGUESS_MIN_PLAYERS,
  DRAWGUESS_ROUND_END_SECONDS,
  DRAWGUESS_ROUNDS_PER_DRAWER,
  DRAWGUESS_WORD_CHOICE_COUNT,
  DRAWGUESS_WORD_SELECT_SECONDS,
} from '@game-judge/game-engine/games/drawguess/public';

import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

/** 开局即猜中的得分：保底加满额速度加成。 */
const MAX_GUESSER_SCORE = DRAWGUESS_GUESS_BASE_SCORE + DRAWGUESS_GUESS_SPEED_BONUS_MAX;

export const DRAWGUESS_RULES = defineGameRules({
  gameType: 'drawguess',
  title: '你画我猜玩法',
  heading: '一人作画，其余人猜',
  intro: '每轮一人当画手作画，其他人在聊天框里打字猜词。猜得越快分越高，画手得分看难度。',
  facts: [
    { label: '人数', value: formatRange(DRAWGUESS_MIN_PLAYERS, DRAWGUESS_MAX_PLAYERS, '人') },
    { label: '作画', value: `${DRAWGUESS_DRAWING_DURATION_SECONDS} 秒` },
  ],
  quickStart: {
    flow: {
      nodes: [
        {
          icon: 'hand-left-outline',
          title: '选词',
          note: [`${DRAWGUESS_WORD_CHOICE_COUNT} 选 1`],
        },
        { icon: 'brush-outline', title: '作画', note: ['不许', '写字'] },
        { icon: 'chatbubbles-outline', title: '猜词', note: ['越快', '越高'] },
        { icon: 'trophy-outline', title: '公布', note: ['看答案'] },
      ],
      loopFrom: 0,
      loop: ['换人再画，', `每人 ${DRAWGUESS_ROUNDS_PER_DRAWER} 轮`],
    },
    perspectives: [
      {
        title: '画手',
        art: 'brush-outline',
        rows: [
          [
            'action',
            '要做',
            {
              before: `${DRAWGUESS_WORD_CHOICE_COUNT} 选 1，${DRAWGUESS_DRAWING_DURATION_SECONDS} 秒画出来，`,
              focus: '不写字和数字',
            },
          ],
          [
            'goal',
            '得分',
            `首个猜中者的一半，之后每人 +${DRAWGUESS_DRAWER_FLAT_AFTER_FIRST}，封顶 ${DRAWGUESS_DRAWER_ROUND_CAP}；全员猜中或无人猜中 0 分`,
          ],
        ],
      },
      {
        title: '猜题者',
        art: 'chatbubbles-outline',
        rows: [
          ['action', '要做', '聊天框打字猜，看字数和拼音首字母提示'],
          [
            'goal',
            '得分',
            {
              before: `${formatRange(DRAWGUESS_GUESS_BASE_SCORE, MAX_GUESSER_SCORE, '分')}，`,
              focus: '越早猜中越高',
              after: '；猜中即锁定',
            },
          ],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [
          [
            'skill',
            '可以',
            { before: '菜单里重新开始，', focus: '比分清零', after: '，座位和设置保留' },
          ],
        ],
      },
    ],
  },
  sections: [
    {
      title: '一轮怎么玩',
      items: [
        {
          icon: 'hand-left-outline',
          title: `画手 ${DRAWGUESS_WORD_CHOICE_COUNT} 选 1`,
          description: {
            steps: [
              `支持 ${DRAWGUESS_MIN_PLAYERS} 至 ${DRAWGUESS_MAX_PLAYERS} 人。`,
              `轮到你当画手时，从 ${DRAWGUESS_WORD_CHOICE_COUNT} 个候选词里选 1 个作画，${DRAWGUESS_WORD_SELECT_SECONDS} 秒内没选则由系统随机指派。`,
              `每人按座位顺序轮流画 ${DRAWGUESS_ROUNDS_PER_DRAWER} 轮。`,
            ],
          },
        },
        {
          icon: 'timer-outline',
          title: `${DRAWGUESS_DRAWING_DURATION_SECONDS} 秒作画`,
          description: {
            ticks: [
              `画手有 ${DRAWGUESS_DRAWING_DURATION_SECONDS} 秒作画。`,
              `第一人猜中后剩余时间最多留 ${DRAWGUESS_FIRST_GUESS_REMAINING_CAP_SECONDS} 秒。`,
              `除画手外全部猜中后 ${DRAWGUESS_ALL_GUESSED_REMAINING_SECONDS} 秒结束本轮。`,
              '画布提供画笔、橡皮、直线、矩形、椭圆和填充工具。',
              '作画不许写字、写数字，这是房间规则。',
            ],
          },
        },
        {
          icon: 'chatbubbles-outline',
          title: '聊天框猜词',
          description:
            '猜题者在聊天框输入猜测提交。请用简体输入。猜中后本轮锁定，不能再猜；猜中的答案只显示「xxx 猜中了」，不公开原文。',
        },
      ],
    },
    {
      title: '怎么计分',
      items: [
        {
          icon: 'flash-outline',
          title: '猜中按速度计分',
          description: {
            ticks: [
              `猜中得 ${DRAWGUESS_GUESS_BASE_SCORE} 分保底 + 最高 ${DRAWGUESS_GUESS_SPEED_BONUS_MAX} 分速度加成。`,
              `开局即猜中得 ${MAX_GUESSER_SCORE} 分，压哨猜中得 ${DRAWGUESS_GUESS_BASE_SCORE} 分。`,
              '速度按作画开始时间计算，倒计时被压缩不影响得分。',
            ],
          },
        },
        {
          icon: 'brush-outline',
          title: '画手得分看难度',
          description: {
            ticks: [
              '首个猜中者得分的一半归画手。',
              `之后每多一人猜中加 ${DRAWGUESS_DRAWER_FLAT_AFTER_FIRST} 分，单轮封顶 ${DRAWGUESS_DRAWER_ROUND_CAP} 分。`,
              '全员猜中则画手本轮 0 分（画得太简单）。',
              '无人猜中则画手 0 分。',
            ],
          },
        },
        {
          icon: 'trophy-outline',
          title: '终局排名',
          description: {
            before: '全部轮次结束后按总分排名；',
            focus: '同分并列',
            after: '，按竞赛排名 1、2、2、4 顺延。',
          },
        },
      ],
    },
    {
      title: '提示',
      items: [
        {
          icon: 'text-outline',
          title: '拼音首字母提示',
          description: {
            ticks: [
              '猜题者看到题目字数和拼音首字母占位（如「3个字 · d _ _」）。',
              `每 ${DRAWGUESS_HINT_REVEAL_INTERVAL_SECONDS} 秒揭示一个首字母，始终至少留一个不揭示。`,
            ],
          },
        },
      ],
    },
  ],
  notices: [
    `作画倒计时结束后公布答案，结算展示 ${DRAWGUESS_ROUND_END_SECONDS} 秒后自动进入下一轮。房主可在菜单中重新开始，清除本局画作、猜词记录和比分，保留座位和设置并返回大厅，不发完成奖励。`,
  ],
});
