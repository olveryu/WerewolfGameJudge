/** 画里有话规则数据，交给共享 `GameRules` 渲染（规则页与房间规则弹窗）。数字一律取引擎常量。 */
import {
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_MIN_PLAYERS,
  DRAWBLUFF_POINTS,
  DRAWBLUFF_ROUNDS,
} from '@game-judge/game-engine/games/drawbluff/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import ballot from '@/assets/journal/ballot.webp';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { defineGameRules } from '@/components/GameRules';
import { formatRange } from '@/utils/formatRange';

import fishing from './assets/fishing.svg';

const artist = { seat: 0, name: '青山', avatarUrl: makeBuiltinAvatarUrl('antlerKing') };
const bonusSteps = Math.ceil(DRAWBLUFF_POINTS.streakLimit / DRAWBLUFF_POINTS.streak);
const points = (score: number) => `+${score.toLocaleString('zh-CN')}`;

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
            example: {
              illustration: fishing,
              ballot,
              title: '示例 · 这一票投给了谁？',
              subject: '小猫钓鱼',
              creator: artist,
              creatorLabel: '画手',
              cases: [
                {
                  voter: { seat: 2, name: '知秋', avatarUrl: makeBuiltinAvatarUrl('dancer') },
                  choice: '小猫钓鱼',
                  label: '真题',
                  correct: true,
                  recipient: artist,
                  credit: '猜中者和画手各得',
                  points: points(DRAWBLUFF_POINTS.correct),
                },
                {
                  voter: { seat: 3, name: '阿白', avatarUrl: makeBuiltinAvatarUrl('dreamcatcher') },
                  choice: '愿者上钩',
                  label: '假答案',
                  correct: false,
                  recipient: { seat: 1, name: '林小鹿', avatarUrl: makeBuiltinAvatarUrl('cupid') },
                  credit: '作者每骗到一人',
                  points: points(DRAWBLUFF_POINTS.bluff),
                },
              ],
              bonusTitle: '连续猜中奖励',
              bonuses: Array.from(
                { length: bonusSteps },
                (_, index) =>
                  [
                    `第 ${index + 2} 次${index === bonusSteps - 1 ? '起' : ''}`,
                    points(
                      Math.min((index + 1) * DRAWBLUFF_POINTS.streak, DRAWBLUFF_POINTS.streakLimit),
                    ),
                  ] as const,
              ),
            },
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
    '选题限时 15 秒，到时随机补选。作画、编答案和投票分别计时，默认不限时。',
    `完成编辑只报准备，继续编辑会撤回准备。作画和编答案全员准备或到时立即锁定收稿。仅投齐后另计 ${SETTLE_COUNTDOWN_MS / 1000} 秒，可改票。未投齐就到时，未投算弃权。`,
    '锁定后自动上传本机作品。房主可确认跳过缺稿。无人交画则结束本轮。',
    '写中真题算神猜，得 1000 分、额外 500 分及连猜奖励，画手得 1000 分，神猜者不再投票。',
    '相同假答案合并，每票每位作者各得 500 分。空白也可投票。排除自己的选项后不足两项则不投，不得猜题分也不中断连猜。无人能投直接揭晓。',
    '揭晓后由房主推进。得分相同并列排名。',
  ],
});
