/** 画里有话规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_MIN_PLAYERS,
} from '@game-judge/game-engine/games/drawbluff/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import drawbluffArt from '@/assets/game-art/drawbluff.webp';
import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

/** 交画、交答案与揭晓的倒计时（秒）：全平台共用的结算倒计时，毫秒常量换算。 */
const SETTLE_COUNTDOWN_SECONDS = SETTLE_COUNTDOWN_MS / 1000;

export const DRAWBLUFF_RULES = defineGameRules({
  gameType: 'drawbluff',
  title: '画里有话玩法',
  heading: '画出秘密题目，编造答案骗过大家',
  intro: '每人选一个秘密题目并同时作画，再为每幅画编假答案并找出真题。得分最高者获胜。',
  cover: drawbluffArt,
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
          ['作画', '从三个候选词中选一个画出来，不能交白卷'],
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
          description: `每人从三个不同的候选词中选一个，大家同时作画，画好点「完成编辑」，全员完成后 ${SETTLE_COUNTDOWN_SECONDS} 秒交画，之后按座位顺序展示。非画手各编一个假答案，同样点「完成编辑」提交，与题目或已提交的答案重复时会被拒，换一个再提交；全员完成后 ${SETTLE_COUNTDOWN_SECONDS} 秒进入选择。再从所有选项中选出真题，投完后还能改；不能选择自己的答案。全员投完后 ${SETTLE_COUNTDOWN_SECONDS} 秒自动揭晓。画里不要写出题目的字。`,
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
          description:
            '猜对得 1000 分，画手每被猜对一次得 1000 分，假答案每骗到一人得 500 分。连续猜对从第二次起额外得分，每次增加 250 分，最多额外 1000 分。',
        },
      ],
    },
  ],
  notices: [
    `作画、编答案和投票都不限时。所有应行动玩家完成后统一倒计时 ${SETTLE_COUNTDOWN_SECONDS} 秒，倒计时内仍可「继续编辑」或改票（继续编辑会取消倒计时，再次全员完成后重新计时），倒计时结束后不再接受修改。揭晓后由房主推进。得分相同并列排名。`,
  ],
});
