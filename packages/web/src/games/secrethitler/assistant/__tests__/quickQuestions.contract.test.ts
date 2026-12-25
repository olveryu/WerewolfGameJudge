/**
 * Contract: every Secret Hitler phase × viewer identity × office has quick questions, at most
 * the shown count, each short enough to read whole on its chip.
 */

import {
  SECRETHITLER_PHASES,
  SECRETHITLER_ROLES,
  type SecrethitlerAssistantContext,
  secrethitlerAssistantContextSchema,
} from '@game-judge/game-engine/games/secrethitler/public';
import { describe, expect, it } from 'vitest';

import { expectQuickQuestionsFit } from '@/test-utils/assistantQuickQuestions';

import {
  generateSecrethitlerQuickQuestions,
  SECRETHITLER_QUICK_QUESTION_COUNT,
} from '../quickQuestions';

const VIEWER_SEAT = 0;
const OTHER_SEAT = 1;
/** The viewer as president, as chancellor, and holding no office. */
const OFFICES = [
  { presidentSeat: VIEWER_SEAT, chancellorSeat: OTHER_SEAT },
  { presidentSeat: OTHER_SEAT, chancellorSeat: VIEWER_SEAT },
  { presidentSeat: OTHER_SEAT, chancellorSeat: null },
] as const;

function context(
  phase: SecrethitlerAssistantContext['phase'],
  myIdentity: SecrethitlerAssistantContext['myIdentity'],
  office: (typeof OFFICES)[number],
): SecrethitlerAssistantContext {
  return secrethitlerAssistantContextSchema.parse({
    phase,
    mySeat: VIEWER_SEAT,
    myIdentity,
    playerCount: 5,
    livingSeats: [0, 1, 2, 3, 4],
    ...office,
    electionTracker: 0,
    liberalPolicies: 0,
    fascistPolicies: 0,
    vetoUnlocked: false,
    myHand: null,
    policyPreview: null,
    knownFascists: [],
    myInvestigation: null,
    winner: null,
  });
}

describe('Secret Hitler quick questions', () => {
  it('does not suggest a personal identity or treat a vacant office as held by the spectator', () => {
    const viewer = { ...context('viewing', null, OFFICES[0]), mySeat: null, presidentSeat: null };
    expect(generateSecrethitlerQuickQuestions(viewer).map(({ text }) => text)).toContain(
      '秘密希特勒规则？',
    );
    expect(
      generateSecrethitlerQuickQuestions({ ...viewer, phase: 'election' }).map(({ text }) => text),
    ).toContain('总统该提名谁？');
  });

  it.each(SECRETHITLER_PHASES)('the %s phase has questions for every viewer', (phase) => {
    for (const identity of [null, ...SECRETHITLER_ROLES]) {
      for (const office of OFFICES) {
        const questions = generateSecrethitlerQuickQuestions(context(phase, identity, office));
        expect(new Set(questions.map(({ id }) => id)).size).toBe(questions.length);
        expectQuickQuestionsFit(
          questions.map(({ text }) => text),
          SECRETHITLER_QUICK_QUESTION_COUNT,
        );
      }
    }
  });
});
