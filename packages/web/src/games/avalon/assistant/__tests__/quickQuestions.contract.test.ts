/** Contract: every Avalon phase × viewer role has quick questions, at most the shown count. */

import {
  AVALON_PHASES,
  AVALON_ROLES,
  type AvalonAssistantContext,
  avalonAssistantContextSchema,
} from '@game-judge/game-engine/games/avalon/public';
import { describe, expect, it } from 'vitest';

import { AVALON_QUICK_QUESTION_COUNT, generateAvalonQuickQuestions } from '../quickQuestions';

function context(
  phase: AvalonAssistantContext['phase'],
  myRole: AvalonAssistantContext['myRole'],
): AvalonAssistantContext {
  return avalonAssistantContextSchema.parse({
    phase,
    mySeat: 0,
    myRole,
    playerCount: 5,
    leaderSeat: null,
    questResults: [],
    rejectStreak: 0,
    vetoLimit: 5,
    proposedSeats: null,
    teamSeats: null,
    evilPeers: null,
    merlinSees: null,
    percivalSees: null,
    ladyHolderSeat: null,
    ladyChecks: [],
    myLadyResult: null,
    winner: null,
  });
}

describe('Avalon quick questions', () => {
  it.each(AVALON_PHASES)('the %s phase has questions for every viewer', (phase) => {
    for (const role of [null, ...AVALON_ROLES]) {
      const questions = generateAvalonQuickQuestions(context(phase, role));
      expect(questions.length).toBeGreaterThan(0);
      expect(questions.length).toBeLessThanOrEqual(AVALON_QUICK_QUESTION_COUNT);
      expect(new Set(questions).size).toBe(questions.length);
    }
  });
});
