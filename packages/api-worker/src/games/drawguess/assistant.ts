import {
  DRAWGUESS_ASSISTANT_PHASES,
  DRAWGUESS_DRAWER_FLAT_AFTER_FIRST,
  DRAWGUESS_DRAWER_ROUND_CAP,
  DRAWGUESS_GUESS_BASE_SCORE,
  DRAWGUESS_GUESS_SPEED_BONUS_MAX,
  DRAWGUESS_MAX_PLAYERS,
} from '@game-judge/game-engine/games/drawguess/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const drawguessAssistantRoute = createRulesAssistantRoute({
  gameType: 'drawguess',
  name: '经典你画我猜',
  phases: DRAWGUESS_ASSISTANT_PHASES,
  maxPlayers: DRAWGUESS_MAX_PLAYERS,
  rules: `画手选词后用图画表达，不许写字或数字；其他人在聊天框输入猜词。猜中得${DRAWGUESS_GUESS_BASE_SCORE}分保底加最高${DRAWGUESS_GUESS_SPEED_BONUS_MAX}分速度奖励，按作画开始时间计算。画手得首个猜中者分数的一半，之后每多一人猜中加${DRAWGUESS_DRAWER_FLAT_AFTER_FIRST}分，封顶${DRAWGUESS_DRAWER_ROUND_CAP}分；全员或无人猜中时画手得零分。每轮揭晓后更换画手，终局按总分排名。`,
});
