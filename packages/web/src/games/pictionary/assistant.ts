import {
  getPictionaryExpectedKind,
  getPictionaryUserSeat,
  PICTIONARY_ASSISTANT_PHASES,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import album from '@/assets/journal/album.webp';
import paint from '@/assets/journal/paint.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const pictionaryAssistant = createRulesAssistant<PictionaryState>({
  title: '画画接龙助手',
  greeting: '可以问我出题、换棒和回放',
  phaseLabel: (state) =>
    PICTIONARY_ASSISTANT_PHASES[
      state.phase === 'answering'
        ? state.stepIndex === 0
          ? 'opening'
          : getPictionaryExpectedKind(state.stepIndex)
        : state.phase
    ],
  getUserSeat: getPictionaryUserSeat,
  questions: [
    question('pictionary-action', '这一棒该画还是猜？', paint),
    question('pictionary-rules', '什么时候能看全篇？', album),
  ],
  shouldPulse: (state) => state.phase !== 'lobby',
});
