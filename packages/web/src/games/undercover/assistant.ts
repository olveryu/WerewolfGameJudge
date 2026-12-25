import {
  getUndercoverUserSeat,
  UNDERCOVER_ASSISTANT_PHASES,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import flag from '@/assets/journal/flag.svg';
import speech from '@/assets/journal/speech.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const undercoverAssistant = createRulesAssistant<UndercoverState>({
  title: '谁是卧底助手',
  greeting: '可以问我描述限制、白板和投票',
  phaseLabel: (state) => UNDERCOVER_ASSISTANT_PHASES[state.phase],
  getUserSeat: getUndercoverUserSeat,
  questions: [
    question('undercover-action', '描述时能说原词吗？', speech),
    question('undercover-rules', '白板怎么玩？', flag),
  ],
  shouldPulse: (state) => state.phase !== 'lobby',
});
