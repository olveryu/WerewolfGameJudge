import {
  DRAWGUESS_ASSISTANT_PHASES,
  type DrawGuessState,
  getDrawGuessUserSeat,
} from '@game-judge/game-engine/games/drawguess/public';

import paint from '@/assets/journal/paint.webp';
import score from '@/assets/journal/score.svg';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const drawguessAssistant = createRulesAssistant<DrawGuessState>({
  title: '经典你画我猜助手',
  greeting: '可以问我画手限制、猜词和计分',
  phaseLabel: (state) => DRAWGUESS_ASSISTANT_PHASES[state.phase.kind],
  getUserSeat: getDrawGuessUserSeat,
  questions: [
    question('drawguess-action', '画手能写字吗？', paint),
    question('drawguess-rules', '猜中后怎么算分？', score),
  ],
  shouldPulse: (state) => state.phase.kind !== 'lobby',
});
