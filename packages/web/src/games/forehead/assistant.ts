import {
  FOREHEAD_ASSISTANT_PHASES,
  type ForeheadView,
  getForeheadUserSeat,
} from '@game-judge/game-engine/games/forehead/public';

import score from '@/assets/journal/score.svg';
import speech from '@/assets/journal/speech.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const foreheadAssistant = createRulesAssistant<ForeheadView>({
  title: '猜猜我是谁助手',
  greeting: '可以问我是非提问、猜牌和罚签',
  phaseLabel: (state) => FOREHEAD_ASSISTANT_PHASES[state.phase.kind],
  getUserSeat: getForeheadUserSeat,
  questions: [
    question('forehead-action', '可以问哪些问题？', speech),
    question('forehead-rules', '猜错会加几枚罚签？', score),
  ],
  shouldPulse: (state) => state.phase.kind !== 'lobby',
});
