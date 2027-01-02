/** 轮流讲故事规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。 */
import {
  DEFAULT_STORY_RELAY_CONFIG,
  STORY_RELAY_MAX_PLAYERS,
  STORY_RELAY_MIN_PLAYERS,
  STORY_RELAY_TEXT_MAX_LENGTH,
} from '@game-judge/game-engine/games/storyrelay/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

export const STORY_RELAY_RULES = defineGameRules({
  gameType: 'storyrelay',
  title: '轮流讲故事玩法',
  heading: '把故事交给下一个人',
  intro: '每人写一个开头，再接着上一段续写。等所有人写完，一起揭晓故事变成了什么。',
  facts: [
    { label: '人数', value: formatRange(STORY_RELAY_MIN_PLAYERS, STORY_RELAY_MAX_PLAYERS, '人') },
    { label: '每段', value: `${STORY_RELAY_TEXT_MAX_LENGTH} 字以内` },
  ],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'create-outline', title: '开头', note: ['各写', '一段'] },
        { icon: 'swap-horizontal-outline', title: '续写', note: ['只看', '上一段'] },
        {
          icon: 'checkmark-circle-outline',
          title: '收稿',
          note: ['全员准备', `${SETTLE_COUNTDOWN_MS / 1000}秒定稿`],
        },
        { icon: 'book-outline', title: '揭晓', note: ['一起', '回放'] },
      ],
      loopFrom: 1,
      loop: ['几人就写几棒，', '每个故事几人就几段'],
    },
    perspectives: [
      {
        title: '每位玩家',
        art: 'people-outline',
        rows: [
          [
            'action',
            '要做',
            { focus: '接上一段写', after: `，最多 ${STORY_RELAY_TEXT_MAX_LENGTH} 字` },
          ],
          ['condition', '规则', '看不到更早的段落和作者'],
        ],
      },
      {
        title: '房主',
        art: 'person-outline',
        rows: [
          [
            'skill',
            '可以',
            { before: '选题目来源，设每棒限时、每棒间隔和揭晓后停留；揭晓时', focus: '暂停、翻页' },
          ],
        ],
      },
    ],
  },
  sections: [
    {
      title: '从开头到揭晓',
      items: [
        {
          icon: 'create-outline',
          title: '各写一个开头',
          description: {
            ticks: [
              '正常（你画我猜）或离谱（画里有话）模式下，每人从三个不重复的题词中选一个，完整写进开头的任意位置。',
              '锁定时开头不合规，就交本机最后一次合规的题词和正文。没有合规稿则等待房主确认跳过。',
              `每段最多 ${STORY_RELAY_TEXT_MAX_LENGTH} 字，含题词。`,
              '自由出题和后续各棒不限题词。',
            ],
          },
        },
        {
          icon: 'swap-horizontal-outline',
          title: '只看紧邻的上一段',
          description: {
            before: '接稿对象随棒次变化。',
            focus: '看不到前文和上一位作者',
            after: '；上一段为空白时可以自由发挥。',
          },
        },
        {
          icon: 'checkmark-circle-outline',
          title: '准备与定稿',
          description: {
            ticks: [
              '每棒默认不限时，点「完成编辑」表示准备好。作品保存在本机。',
              '除选题开头外，也可交空白。',
              `点「继续编辑」撤回准备。全员准备好后另计 ${SETTLE_COUNTDOWN_MS / 1000} 秒定稿，可直接修改。`,
              '未齐就到时则立即锁定。锁定后自动上传，收齐才换棒。房主可确认跳过缺稿。',
            ],
          },
        },
        {
          icon: 'book-outline',
          title: '每人每个故事只写一次',
          description: {
            steps: [
              'N 人共写 N 棒，每个故事 N 段。',
              '末棒提示「这是最后一棒，请为故事写一个结尾。」不另加一棒。',
              `回放默认每段 ${DEFAULT_STORY_RELAY_CONFIG.galleryItemDurationSeconds} 秒自动播放，房主可暂停、翻页，结束后可回读并分享故事图片。`,
            ],
          },
        },
      ],
    },
    {
      title: '房主',
      items: [
        {
          icon: 'refresh-outline',
          title: '重新开始',
          description: '房主可以不入座。重新开始会清空当前故事；未完成的对局不结算完成奖励。',
        },
      ],
    },
  ],
  notices: [
    '成人内容默认关闭。开启后混抽成人和普通题词，仅影响系统抽题，不审核玩家创作。',
    '不计分，不判胜负，不排名。请在原设备和浏览器中完成收稿。',
  ],
});
