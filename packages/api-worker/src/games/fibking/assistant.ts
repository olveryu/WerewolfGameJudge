import {
  FIB_ASSISTANT_PHASES,
  FIB_MAX_PLAYERS,
} from '@game-judge/game-engine/games/fibking/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const fibkingAssistantRoute = createRulesAssistantRoute({
  gameType: 'fibking',
  name: '瞎掰王',
  phases: FIB_ASSISTANT_PHASES,
  maxPlayers: FIB_MAX_PLAYERS,
  rules: `全员确认身份后由房主开始。老实人用自己的话解释真实释义，不要念原文；瞎掰王编造释义。大聪明听完描述找老实人，房主代点座位，立即公开被选者身份。选中老实人直接公布答案，否则可继续指认。房主可以作废本轮重抽，下一轮会重新分配身份。`,
});
