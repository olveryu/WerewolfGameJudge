import {
  FOREHEAD_ASSISTANT_PHASES,
  FOREHEAD_MAX_PLAYERS,
} from '@game-judge/game-engine/games/forehead/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const foreheadAssistantRoute = createRulesAssistantRoute({
  gameType: 'forehead',
  name: '猜猜我是谁',
  phases: FOREHEAD_ASSISTANT_PHASES,
  maxPlayers: FOREHEAD_MAX_PLAYERS,
  rules: `每人看不到自己的身份。轮到时可以当面问一个能用是或不是回答的问题，其他人如实回答；问过点「我问完了」加一罚签，点「不问」不加。然后选「我要猜」从候选牌中选一张，或选「不猜」，都结束本回合。猜错再加一罚签并锁定该牌，不会换身份。猜中不再轮到。不能认输。所有人结束后仅猜中者按罚签从少到多排名，同分并列；无人猜中则本局作废。`,
});
