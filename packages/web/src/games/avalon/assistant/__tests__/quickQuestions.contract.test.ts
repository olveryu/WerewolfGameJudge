/**
 * Contract: every Avalon phase × viewer role has quick questions, at most the shown count, each
 * short enough to read whole on its chip.
 */

import {
  AVALON_PHASES,
  AVALON_ROLES,
  type AvalonAssistantContext,
  avalonAssistantContextSchema,
} from '@game-judge/game-engine/games/avalon/public';
import { describe, expect, it } from 'vitest';

import { expectQuickQuestionsFit } from '@/test-utils/assistantQuickQuestions';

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
  it('offers rules rather than personal identity prompts to a spectator during role viewing', () => {
    const viewer = { ...context('viewing', null), mySeat: null };
    expect(generateAvalonQuickQuestions(viewer).map(({ text }) => text)).toContain(
      '阿瓦隆基本规则？',
    );
  });

  it.each(AVALON_PHASES)('the %s phase has questions for every viewer', (phase) => {
    for (const role of [null, ...AVALON_ROLES]) {
      const questions = generateAvalonQuickQuestions(context(phase, role));
      expectQuickQuestionsFit(
        questions.map(({ text }) => text),
        AVALON_QUICK_QUESTION_COUNT,
      );
      expect(new Set(questions.map(({ id }) => id)).size).toBe(questions.length);
    }
  });

  it('distinguishes leadership, self, opening, deduction and voting on one nomination screen', () => {
    const questions = generateAvalonQuickQuestions(context('nominate', 'loyalServant'));
    expect(new Set(questions.map(({ art }) => art)).size).toBe(5);
    expect(questions.slice(-2)).toEqual(
      generateAvalonQuickQuestions(context('vote', 'loyalServant')).slice(-2),
    );
  });
});
