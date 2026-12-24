/** 画里有话规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_MIN_PLAYERS,
  DRAWBLUFF_POINTS,
  DRAWBLUFF_ROUNDS,
} from '@game-judge/game-engine/games/drawbluff/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

export const DRAWBLUFF_RULES = defineGameRules({
  gameType: 'drawbluff',
  title: '画里有话玩法',
  heading: '画出秘密题目，编造答案骗过大家',
  intro: '每人选一个秘密题目并同时作画，再为每幅画编假答案并找出真题。得分最高者获胜。',
  facts: [
    { label: '每人作画', value: formatRange(DRAWBLUFF_ROUNDS.min, DRAWBLUFF_ROUNDS.max, '轮') },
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
          ['action', '作画', '从三个候选词中选一个画出来，不能交白卷'],
          ['action', '猜画', { before: '为别人的画编假答案并', focus: '选出真题' }],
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
          description: {
            before:
              '每人从三个不同的候选词中选一个，大家同时作画，之后按座位顺序展示。非画手各编一个假答案，再从所有选项中选出真题；',
            focus: '不能选择自己的答案',
            after: '。画里不要写出题目的字。',
          },
        },
        {
          icon: 'gift-outline',
          title: '给画手送互动',
          description:
            '编答案、投票和揭晓时，画手以外的玩家每幅画可以给画手送一次鲜花、鸡蛋或番茄，不影响得分。',
        },
        {
          icon: 'trophy-outline',
          title: '得分与揭晓',
          description: {
            rows: [
              ['猜对', `每次 ${DRAWBLUFF_POINTS.correct} 分`],
              ['画手', `每被猜对一次得 ${DRAWBLUFF_POINTS.artist} 分`],
              ['假答案', `每骗到一人得 ${DRAWBLUFF_POINTS.bluff} 分`],
              [
                '连续猜对',
                `从第二次起额外得分，每次增加 ${DRAWBLUFF_POINTS.streak} 分，最多额外 ${DRAWBLUFF_POINTS.streakLimit} 分。`,
              ],
            ],
          },
        },
      ],
    },
  ],
  notices: [
    `作画、编答案和投票不限时。每阶段全员交齐后倒计时 ${SETTLE_COUNTDOWN_MS / 1000} 秒，截止前可重新提交或改票，不会延长倒计时。`,
    '点「完成编辑」保存；「继续编辑」不会撤回已交内容。以截止前最后一次提交成功的版本为准。',
    '揭晓后由房主推进。得分相同并列排名。',
  ],
});
