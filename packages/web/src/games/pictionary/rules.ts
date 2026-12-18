/** 画画接龙规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
} from '@game-judge/game-engine/games/pictionary/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import pictionaryArt from '@/assets/game-art/pictionary.webp';
import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

/** 收稿倒计时（秒）：全平台共用的结算倒计时，毫秒常量换算。 */
const SETTLE_COUNTDOWN_SECONDS = SETTLE_COUNTDOWN_MS / 1000;

export const PICTIONARY_RULES = defineGameRules({
  gameType: 'pictionary',
  title: '画画接龙玩法',
  heading: '画得像不像不重要，传得离谱才有趣',
  intro: `一人一道开场题，最后一起看答案。支持 ${PICTIONARY_MIN_PLAYERS} 至 ${PICTIONARY_MAX_PLAYERS} 人，游戏棒数等于玩家人数。作答不限时，全员完成编辑后 ${SETTLE_COUNTDOWN_SECONDS} 秒自动收稿，全部收齐后继续。`,
  cover: pictionaryArt,
  facts: [
    { label: '人数', value: formatRange(PICTIONARY_MIN_PLAYERS, PICTIONARY_MAX_PLAYERS, '人') },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'create-outline', title: '出题', note: ['各写', '一题'] },
        { icon: 'brush-outline', title: '画画', note: ['只看', '上一棒'] },
        { icon: 'chatbubbles-outline', title: '猜词', note: ['看图', '写字'] },
        { icon: 'images-outline', title: '揭晓', note: ['一起', '回放'] },
      ],
      loopFrom: 1,
      loop: ['字画交替传下去，', '几人就几棒'],
    },
    perspectives: [
      {
        title: '每位玩家',
        art: 'people-outline',
        rows: [
          ['要做', '看到字就画，看到画就猜'],
          ['规则', '只看上一棒，全员完成后收稿'],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [['可以', '设间隔和揭晓时长；揭晓时暂停、翻页']],
      },
    ],
  },
  sections: [
    {
      title: '接龙流程',
      items: [
        {
          icon: 'create-outline',
          title: '各自出题',
          description: '第一轮每个人写下一个题目，交给下一位玩家作画。',
        },
        {
          icon: 'brush-outline',
          title: '只看上一棒',
          description: '看到文字就画画，看到画就猜词，不能回看更早的内容。',
        },
        {
          icon: 'swap-horizontal-outline',
          title: '随机接龙不重复',
          description: 'N 人共 N 棒，文字和绘画交替，同一本画册每人只参与一次。',
        },
        {
          icon: 'images-outline',
          title: '一起揭晓',
          description:
            '最后同步揭晓每条接龙，文字逐字出现，画作按保留的笔画顺序回放，看题目如何一路变形。',
        },
      ],
    },
  ],
  notices: [
    '作答时只展示当前需要接续的一项，作者会在结果播放时揭晓。',
    `作答不限时。画好或写好后点「完成编辑」，全员完成后 ${SETTLE_COUNTDOWN_SECONDS} 秒收稿；倒计时内仍可「继续编辑」，倒计时随之取消，再次全员完成后重新计时。倒计时结束后不再接受修改。`,
  ],
});
