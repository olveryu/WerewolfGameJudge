import {
  getStoryRelayUserSeat,
  STORY_RELAY_ASSISTANT_PHASES,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import book from '@/assets/journal/book.webp';
import quill from '@/assets/journal/quill.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const storyrelayAssistant = createRulesAssistant<StoryRelayState>({
  title: '轮流讲故事助手',
  greeting: '可以问我开头、续写和故事回放',
  phaseLabel: (state) =>
    STORY_RELAY_ASSISTANT_PHASES[
      state.phase === 'answering' ? (state.stepIndex === 0 ? 'opening' : 'writing') : state.phase
    ],
  getUserSeat: getStoryRelayUserSeat,
  questions: [
    question('storyrelay-action', '续写能看几段？', quill),
    question('storyrelay-rules', '故事结束后怎么看？', book),
  ],
  shouldPulse: (state) => state.phase !== 'lobby',
});
