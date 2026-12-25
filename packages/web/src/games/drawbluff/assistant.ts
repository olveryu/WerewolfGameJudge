import {
  DRAWBLUFF_ASSISTANT_PHASES,
  type DrawbluffView,
  getDrawbluffUserSeat,
} from '@game-judge/game-engine/games/drawbluff/public';

import quill from '@/assets/journal/quill.webp';
import score from '@/assets/journal/score.svg';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const drawbluffAssistant = createRulesAssistant<DrawbluffView>({
  title: '画里有话助手',
  greeting: '可以问我作画、编答案和投票计分',
  phaseLabel: (state) => DRAWBLUFF_ASSISTANT_PHASES[state.match?.stage ?? 'lobby'],
  getUserSeat: getDrawbluffUserSeat,
  questions: [
    question('drawbluff-action', '怎么写干扰答案？', quill),
    question('drawbluff-rules', '投票后怎么算分？', score),
  ],
  shouldPulse: (state) => state.phase.kind !== 'lobby',
});
