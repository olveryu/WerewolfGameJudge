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
  rules: `每人三选一同时作画，不交白卷、不写题目中的字。逐幅展示时，非画手各写一个贴合画面的假答案，再选出真题，不能投自己的答案。全员提交后倒计时，截止前可以重新提交或改票。猜对得${DRAWBLUFF_POINTS.correct}分，画手每被猜对一次得${DRAWBLUFF_POINTS.artist}分，假答案每骗到一人得${DRAWBLUFF_POINTS.bluff}分。连续猜对从第二次起每次额外增加${DRAWBLUFF_POINTS.streak}分，上限${DRAWBLUFF_POINTS.streakLimit}分。揭晓后房主推进。`,
});
