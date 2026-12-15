/**
 * A controlled seat's own records in the match projection (`ownAnswers`, `votes`, private word
 * choices and pictures hold the viewer's seat and the bot seats the host took over). The stage
 * reads them only where the projection says they exist, so a missing record is a projection bug.
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';

/** A seated viewer at word choice always has their dealt words; a missing record is a projection bug. */
export function requireOwnWordChoices(match: DrawbluffMatchView, seat: number) {
  const choices = match.privateWordChoices.find((entry) => entry.seat === seat);
  if (choices === undefined)
    throw new Error(`[FAIL-FAST] drawbluff(wordSelect): seat ${seat} has no dealt words`);
  return choices;
}

/** A seat's own word to draw; every match seat has chosen one before drawing starts. */
export function requireOwnPrompt(match: DrawbluffMatchView, seat: number): string {
  const own = match.privatePictures.find((item) => item.artistSeat === seat);
  if (own === undefined)
    throw new Error(`[FAIL-FAST] drawbluff(${match.stage}): seat ${seat} has no own picture`);
  return own.prompt;
}

/** The answer a controlled seat handed in for the current picture, from the projection. */
export function requireOwnAnswer(match: DrawbluffMatchView, seat: number): string {
  const own = match.ownAnswers.find((entry) => entry.seat === seat);
  if (own === undefined)
    throw new Error(
      `[FAIL-FAST] drawbluff(answer): seat ${seat} submitted an answer for picture ${match.pictureIndex} but ownAnswers has none`,
    );
  return own.text;
}

/** The choice a controlled seat voted for on the current picture, from the projection. */
export function requireOwnVote(match: DrawbluffMatchView, seat: number): string {
  const vote = match.votes.find((entry) => entry.seat === seat);
  if (vote === undefined)
    throw new Error(
      `[FAIL-FAST] drawbluff(vote): seat ${seat} voted on picture ${match.pictureIndex} but has no visible vote`,
    );
  const choice = match.choices.find((entry) => entry.id === vote.optionId);
  if (choice === undefined)
    throw new Error(
      `[FAIL-FAST] drawbluff(vote): seat ${seat} on picture ${match.pictureIndex} points to missing option ${vote.optionId}`,
    );
  return choice.text;
}
