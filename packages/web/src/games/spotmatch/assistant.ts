import {
  getSpotmatchUserSeat,
  SPOTMATCH_ASSISTANT_PHASES,
  type SpotmatchState,
} from '@game-judge/game-engine/games/spotmatch/public';

import eye from '@/assets/journal/eye.webp';
import lock from '@/assets/journal/lock.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const spotmatchAssistant = createRulesAssistant<SpotmatchState>({
  title: '一眼成对助手',
  greeting: '可以问我找图、误点和出牌',
  phaseLabel: (state) => SPOTMATCH_ASSISTANT_PHASES[state.phase.kind],
  getUserSeat: getSpotmatchUserSeat,
  questions: [
    question('spotmatch-action', '怎么找相同图案？', eye),
    question('spotmatch-rules', '点错了会怎样？', lock),
  ],
  shouldPulse: (state) => state.phase.kind !== 'lobby',
});
