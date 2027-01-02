import {
  DRAWBLUFF_ASSISTANT_PHASES,
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_POINTS,
} from '@game-judge/game-engine/games/drawbluff/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const drawbluffAssistantRoute = createRulesAssistantRoute({
  gameType: 'drawbluff',
  name: '画里有话',
  phases: DRAWBLUFF_ASSISTANT_PHASES,
  maxPlayers: DRAWBLUFF_MAX_PLAYERS,
  rules: `每人三选一同时作画，不交白卷、不写题目中的字。逐幅展示时，非画手各写一个贴合画面的假答案，再选出真题，不能投自己的答案。作画、编答案和投票默认不限时，可开启各阶段独立限时。交齐后最多再等5秒，不延长原时限，以截止前最后提交成功的版本为准。跳过未交的画，无画则结束本轮。未交的假答案不进选项，没有假答案则直接揭晓，不计分。未投票视为弃权。猜对得${DRAWBLUFF_POINTS.correct}分，画手每被猜对一次得${DRAWBLUFF_POINTS.artist}分，假答案每骗到一人得${DRAWBLUFF_POINTS.bluff}分。连续猜对从第二次起每次额外增加${DRAWBLUFF_POINTS.streak}分，上限${DRAWBLUFF_POINTS.streakLimit}分。揭晓后房主推进。`,
});
