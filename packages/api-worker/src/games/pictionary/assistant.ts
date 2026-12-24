import {
  PICTIONARY_ASSISTANT_PHASES,
  PICTIONARY_MAX_PLAYERS,
} from '@game-judge/game-engine/games/pictionary/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const pictionaryAssistantRoute = createRulesAssistantRoute({
  gameType: 'pictionary',
  name: '画画接龙',
  phases: PICTIONARY_ASSISTANT_PHASES,
  maxPlayers: PICTIONARY_MAX_PLAYERS,
  rules: `第一棒每人出一题，之后只看上一棒，看到字就画，看到画就写下猜词。人数就是棒数。点「完成编辑」提交，全员交齐后倒计时，截止前可重新提交。全部棒次结束进入揭晓，大家一起按顺序看完整接龙，房主可暂停和翻页。`,
});
