import {
  FIB_ASSISTANT_PHASES,
  type FibState,
  getFibUserSeat,
} from '@game-judge/game-engine/games/fibking/public';

import ballot from '@/assets/journal/ballot.webp';
import speech from '@/assets/journal/speech.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const fibkingAssistant = createRulesAssistant<FibState>({
  title: '瞎掰王助手',
  phaseLabel: (state) => FIB_ASSISTANT_PHASES[state.phase],
  getUserSeat: getFibUserSeat,
  questions: [
    question('fibking-action', '大聪明怎么选人？', ballot),
    question('fibking-rules', '老实人要做什么？', speech),
  ],
  shouldPulse: (state) => state.phase !== 'lobby',
});
