/** 画画接龙规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。 */
import {
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
} from '@game-judge/game-engine/games/pictionary/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

export const PICTIONARY_RULES = defineGameRules({
  gameType: 'pictionary',
  title: '画画接龙玩法',
  heading: '画得像不像不重要，传得离谱才有趣',
  intro: `一人一道开场题，最后一起看答案。支持 ${PICTIONARY_MIN_PLAYERS} 至 ${PICTIONARY_MAX_PLAYERS} 人，游戏棒数等于玩家人数。每棒默认不限时，点「完成编辑」提交。`,
  facts: [
    { label: '人数', value: formatRange(PICTIONARY_MIN_PLAYERS, PICTIONARY_MAX_PLAYERS, '人') },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'create-outline', title: '出题', note: ['每人', '一题'] },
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
          ['action', '要做', '看到字就画，看到画就猜'],
          ['condition', '规则', { focus: '只看上一棒', after: '，提交后仍可修改' }],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [
          [
            'skill',
            '可以',
            { before: '选题目来源，设每棒限时、换棒和揭晓时长；揭晓时', focus: '暂停、翻页' },
          ],
        ],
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
          description: {
            ticks: [
              '正常（你画我猜）或离谱（画里有话）模式下，每人从三个不重复的题词中选一个，交给下一位玩家作画。',
              '玩家出题模式下，每人自己写题目。',
            ],
          },
        },
        {
          icon: 'brush-outline',
          title: '只看上一棒',
          description: {
            before: '看到文字就画画，看到画就猜词，',
            focus: '不能回看更早的内容',
            after: '。',
          },
        },
        {
          icon: 'swap-horizontal-outline',
          title: '随机接龙不重复',
          description: {
            ticks: [
              'N 人共 N 棒，文字和绘画交替，同一本画册每人只参与一次。',
              `全员提交后最多再等 ${SETTLE_COUNTDOWN_MS / 1000} 秒，不超过本棒限时。`,
              '到时没交的记为「超时未提交」，下一棒可自由发挥。',
              '点「继续编辑」不会撤回提交或重置倒计时。',
              '截止时以最后一次成功提交的内容为准。',
            ],
          },
        },
        {
          icon: 'images-outline',
          title: '一起揭晓',
          description: {
            steps: [
              '最后同步揭晓每条接龙。',
              '文字逐字出现。',
              '画作按保留的笔画顺序回放，看题目如何一路变形。',
            ],
          },
        },
      ],
    },
  ],
  notices: [
    '成人内容默认关闭。开启后混抽成人和普通题词，仅影响系统抽题，不审核玩家创作。',
    '作答时只展示当前需要接续的一项，作者会在结果播放时揭晓。不计分，不判胜负，不排名。',
  ],
});
