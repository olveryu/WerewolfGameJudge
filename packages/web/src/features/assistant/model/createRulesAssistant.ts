import type { RulesAssistantContext } from '@game-judge/game-engine/platform/assistant';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { GameAssistant, IllustratedQuestion } from './GameAssistant';

/** Only project a public label and the signed-in viewer's own numbered seat. */
export function createRulesAssistant<T extends BaseGameState<string>>(
  content: {
    title: string;
    greeting: string;
    phaseLabel: (state: T) => string;
    questions: readonly IllustratedQuestion[];
    shouldPulse: (state: T) => boolean;
  } & (
    | { getUserSeat: (state: T, userId: string) => number | null }
    | { isParticipant: (state: T, userId: string) => boolean }
  ),
): GameAssistant<T, RulesAssistantContext> {
  const { title, greeting, phaseLabel, questions, shouldPulse } = content;
  return {
    title,
    greeting,
    phaseLabel,
    shouldPulse,
    isSeated:
      'isParticipant' in content
        ? content.isParticipant
        : (state, userId) => content.getUserSeat(state, userId) !== null,
    buildContext: (state, userId) => ({
      phase: phaseLabel(state),
      mySeat: 'getUserSeat' in content ? content.getUserSeat(state, userId) : null,
    }),
    quickQuestions: () => questions,
  };
}
