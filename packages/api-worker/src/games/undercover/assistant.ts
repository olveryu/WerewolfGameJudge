import {
  UNDERCOVER_ASSISTANT_PHASES,
  UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS,
  UNDERCOVER_MAX_PLAYERS,
} from '@game-judge/game-engine/games/undercover/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const undercoverAssistantRoute = createRulesAssistantRoute({
  gameType: 'undercover',
  name: '谁是卧底',
  phases: UNDERCOVER_ASSISTANT_PHASES,
  maxPlayers: UNDERCOVER_MAX_PLAYERS,
  rules: `平民与卧底拿到相关但不同的词，不知道自己属于哪一方。可选白板没有词，听别人描述后尝试融入。全员确认词卡后从随机首位按座位轮流描述，不能直接说原词。线下指人投票，房主确认出局，出局者不再描述或投票。白板活到只剩${UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS}人时独赢。无白板存活时，卧底全出局则平民胜，否则卧底人数不少于平民则卧底胜。`,
});
