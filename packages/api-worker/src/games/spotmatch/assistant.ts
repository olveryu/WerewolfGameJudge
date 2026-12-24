import {
  SPOTMATCH_ASSISTANT_PHASES,
  SPOTMATCH_MAX_PLAYERS,
  SPOTMATCH_WRONG_LOCK_MS,
} from '@game-judge/game-engine/games/spotmatch/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const spotmatchAssistantRoute = createRulesAssistantRoute({
  gameType: 'spotmatch',
  name: '一眼成对',
  phases: SPOTMATCH_ASSISTANT_PHASES,
  maxPlayers: SPOTMATCH_MAX_PLAYERS,
  rules: `所有人同时比较自己的顶牌和桌面公共牌，找唯一相同的图案，点击任一张牌上的这个图案即可。点错自己会锁定${SPOTMATCH_WRONG_LOCK_MS / 1000}秒。点对后顶牌变为公共牌，短暂停顿后继续按新牌找图，最先出完手牌者获胜。`,
});
