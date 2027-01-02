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
  rules: `第一棒每人出一题，之后只看上一棒，看到字就画，看到画就写下猜词。人数就是棒数。点「完成编辑」提交。每棒默认不限时，可设30至180秒。交齐后最多再等5秒，不超过本棒限时。截止前最后一次成功提交有效，超时未提交则下一棒自由发挥。全部棒次结束进入揭晓，大家一起按顺序看完整接龙，房主可暂停和翻页。`,
});
