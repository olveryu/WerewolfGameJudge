/** 瞎掰王规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。 */
import {
  FIB_MAX_PLAYERS,
  FIB_MIN_PLAYERS,
  FIB_ROLES,
} from '@game-judge/game-engine/games/fibking/public';

import { defineGameRules } from '@/components/GameRules';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

import { getRolePortrait } from './assets/roleAvatars';

export const FIBKING_RULES = defineGameRules({
  gameType: 'fibking',
  title: '瞎掰王玩法',
  heading: '真假释义，只能相信描述',
  intro: '每轮所有玩家看到同一个词。老实人知道真实释义，瞎掰王编造释义，大聪明根据描述判断真相。',
  facts: [{ label: '人数', value: formatRange(FIB_MIN_PLAYERS, FIB_MAX_PLAYERS, '人') }],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'eye-outline', title: '看身份', note: ['全员', '确认'] },
        { icon: 'chatbubbles-outline', title: '描述', note: ['轮流', '讲释义'] },
        { icon: 'locate-outline', title: '选人', note: ['房主', '代点'] },
        { icon: 'flag-outline', title: '公布', note: ['选中', '老实人'] },
      ],
      loopFrom: 0,
      loop: ['换词再来，', '身份重新分'],
    },
    perspectives: [
      {
        title: '大聪明',
        art: getRolePortrait('guesser'),
        rows: [
          ['knowledge', '知道', '有词，没有释义'],
          ['action', '要做', { before: '听完', focus: '找出老实人', after: '，由房主代点' }],
        ],
      },
      {
        title: '老实人',
        art: getRolePortrait('honest'),
        rows: [
          ['knowledge', '知道', '词和真释义'],
          ['action', '要做', { focus: '用自己的话讲', after: '，别念原文' }],
        ],
      },
      {
        title: '瞎掰王',
        art: getRolePortrait('fibber'),
        rows: [
          ['knowledge', '知道', '有词，没有释义'],
          ['action', '要做', { focus: '编得像真的' }],
        ],
      },
    ],
  },
  sections: [
    {
      title: `${formatChineseCount(FIB_ROLES.length)}个身份`,
      items: [
        {
          icon: 'search-outline',
          title: '大聪明',
          description: '能看到本轮词语，但看不到真实释义。听完描述后判断谁说的是真话。',
        },
        {
          icon: 'checkmark-circle-outline',
          title: '老实人',
          description: {
            before: '能看到词语和真实释义。用自己的话准确描述，但',
            focus: '不能直接念出答案',
            after: '。',
          },
        },
        {
          icon: 'sparkles-outline',
          title: '瞎掰王',
          description: '能看到词语，但看不到真实释义。编出听起来可信的解释。',
        },
      ],
    },
    {
      title: '一轮流程',
      items: [
        {
          icon: 'eye-outline',
          title: '查看身份',
          description: '每位玩家确认自己的身份和可见信息；全员确认后由房主开始游戏。',
        },
        {
          icon: 'chatbubbles-outline',
          title: '依次描述',
          description: '玩家围绕词语给出解释，大聪明听取所有描述。',
        },
        {
          icon: 'locate-outline',
          title: '大聪明选人',
          description: {
            rows: [
              ['指认', '房主代大聪明点选座位，被选中的座位身份立即公开。'],
              ['选中老实人', '直接公布答案并结束本轮。'],
              ['其他身份', '可以继续指认。'],
            ],
          },
        },
        {
          icon: 'refresh-outline',
          title: '重新抽词（可选）',
          description:
            '当前词语不合适时，房主可作废本轮并重新抽词、分配身份；已出现的词语不会重复。',
        },
        {
          icon: 'flag-outline',
          title: '公布答案',
          description: '房主结束本轮，公开真实释义、老实人与所有身份。',
        },
        {
          icon: 'refresh-outline',
          title: '下一轮',
          description: '座位保持不变，系统抽取新词并重新分配身份。',
        },
        {
          icon: 'stop-circle-outline',
          title: '结束游戏',
          description: '答案公布后返回大厅并保留当前座位，可以调整玩家或房间设置。',
        },
        {
          icon: 'stop-circle-outline',
          title: '放弃游戏（可选）',
          description: '答案公布前也可返回大厅；当前座位和已出现的词语记录都会保留。',
        },
      ],
    },
  ],
  notices: ['大聪明在查看身份时就公开；被选中的座位身份立即公开，其余身份直到公布答案才公开。'],
});
