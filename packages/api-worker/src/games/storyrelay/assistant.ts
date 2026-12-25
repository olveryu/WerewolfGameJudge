import {
  STORY_RELAY_ASSISTANT_PHASES,
  STORY_RELAY_MAX_PLAYERS,
  STORY_RELAY_TEXT_MAX_LENGTH,
} from '@game-judge/game-engine/games/storyrelay/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const storyrelayAssistantRoute = createRulesAssistantRoute({
  gameType: 'storyrelay',
  name: '轮流讲故事',
  phases: STORY_RELAY_ASSISTANT_PHASES,
  maxPlayers: STORY_RELAY_MAX_PLAYERS,
  rules: `每人先写一段开头，之后只能看到上一段，不能看到更早的段落或作者。每段最多${STORY_RELAY_TEXT_MAX_LENGTH}字。全员提交后倒计时换棒，几人就有几棒。全部写完后进入揭晓，一起逐段回放完整故事，房主可暂停、翻页。`,
});
