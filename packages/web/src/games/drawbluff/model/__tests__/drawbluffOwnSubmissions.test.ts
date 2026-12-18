/**
 * A controlled seat's own answer and vote come from the projection; a seat listed as submitted
 * without its record (or a record without the listing) is a projection bug and throws with the
 * seat and picture.
 */
import { projectDrawbluffStateForUser } from '@game-judge/game-engine/games/drawbluff/public';

import {
  buildDrawbluffTestLobby,
  driveDrawbluffTestCommand,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';

import { readOwnVote, requireOwnAnswer } from '../drawbluffOwnSubmissions';

const started = startDrawbluffTestGame(buildDrawbluffTestLobby());

function matchAt(stage: 'voting' | 'reveal') {
  const match = projectDrawbluffStateForUser(
    playDrawbluffTestGameToStage(started, stage),
    'host',
  ).match;
  if (match === null) throw new Error('Missing match');
  return match;
}

/** The host has voted for the truth for bot seat 2; the other guessers have not voted yet. */
function matchWithHostVote() {
  const voting = playDrawbluffTestGameToStage(started, 'voting');
  const truth = voting.match?.choices.find((choice) => choice.authorSeat === null);
  if (voting.match === null || truth === undefined) throw new Error('Missing the true answer');
  const { gameSequence } = voting;
  const { round, pictureIndex } = voting.match;
  const voted = driveDrawbluffTestCommand(
    voting,
    { type: 'drawbluff.vote.submit', gameSequence, round, pictureIndex, optionId: truth.id },
    'host',
    2,
  );
  const match = projectDrawbluffStateForUser(voted, 'host').match;
  if (match === null) throw new Error('Missing match');
  return { match, truth: truth.id };
}

it('reads a controlled seat’s answer and vote', () => {
  expect(requireOwnAnswer(matchAt('voting'), 2)).toBe('假答案2');
  const { match, truth } = matchWithHostVote();
  expect(readOwnVote(match, 2)).toBe(truth);
  // A guesser who has not voted yet has no vote to read.
  expect(readOwnVote(match, 3)).toBeNull();
});

it('throws when the answer record is missing', () => {
  const match = { ...matchAt('voting'), ownAnswers: [] };
  expect(() => requireOwnAnswer(match, 2)).toThrow(
    '[FAIL-FAST] drawbluff(answer): seat 2 submitted an answer for picture 0 but ownAnswers has none',
  );
});

it('throws when the vote disagrees with submittedVoteSeats or points to a missing option', () => {
  const { match } = matchWithHostVote();
  expect(() => readOwnVote({ ...match, votes: [] }, 2)).toThrow(
    '[FAIL-FAST] drawbluff(vote): seat 2 vote on picture 0 disagrees with submittedVoteSeats',
  );
  expect(() => readOwnVote({ ...match, votes: [{ seat: 2, optionId: 'gone' }] }, 2)).toThrow(
    '[FAIL-FAST] drawbluff(vote): seat 2 on picture 0 points to missing option gone',
  );
});
