/**
 * A controlled seat's own answer and vote come from the projection; a seat listed as submitted
 * without its record is a projection bug and throws with the seat and picture.
 */
import { projectDrawbluffStateForUser } from '@game-judge/game-engine/games/drawbluff/public';

import {
  buildDrawbluffTestLobby,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';

import { requireOwnAnswer, requireOwnVote } from '../drawbluffOwnSubmissions';

const started = startDrawbluffTestGame(buildDrawbluffTestLobby());

function matchAt(stage: 'voting' | 'reveal') {
  const match = projectDrawbluffStateForUser(
    playDrawbluffTestGameToStage(started, stage),
    'host',
  ).match;
  if (match === null) throw new Error('Missing match');
  return match;
}

it('reads a controlled seat’s answer and vote', () => {
  expect(requireOwnAnswer(matchAt('voting'), 2)).toBe('假答案2');
  expect(requireOwnVote(matchAt('reveal'), 2)).toBe('第1轮题目0');
});

it('throws when the answer record is missing', () => {
  const match = { ...matchAt('voting'), ownAnswers: [] };
  expect(() => requireOwnAnswer(match, 2)).toThrow(
    '[FAIL-FAST] drawbluff(answer): seat 2 submitted an answer for picture 0 but ownAnswers has none',
  );
});

it('throws when the vote is missing or points to a missing option', () => {
  const reveal = matchAt('reveal');
  expect(() => requireOwnVote({ ...reveal, votes: [] }, 2)).toThrow(
    '[FAIL-FAST] drawbluff(vote): seat 2 voted on picture 0 but has no visible vote',
  );
  expect(() => requireOwnVote({ ...reveal, votes: [{ seat: 2, optionId: 'gone' }] }, 2)).toThrow(
    '[FAIL-FAST] drawbluff(vote): seat 2 on picture 0 points to missing option gone',
  );
});
