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
  rules: `每人看不到自己的身份。轮到时自动加一罚签，当面问一个能用是或不是回答的问题，其他人如实回答。再从候选牌中选「猜一个」或「本轮不猜」。猜错再加一罚签并锁定该牌，本回合结束，不会换身份。猜中不再轮到；可以在工具中认输。所有人结束后仅猜中者按罚签从少到多排名，同分并列；无人猜中则本局作废。`,
});
