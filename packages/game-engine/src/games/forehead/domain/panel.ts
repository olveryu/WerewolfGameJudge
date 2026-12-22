/**
 * The cards one viewer may guess from for one seat, and keeps on screen once that seat has solved.
 *
 * A seat guesses from its own 24 cards. When the host plays in the same game and controls a test
 * seat, the bot's real 24 cards would expose the host's own answer (the host's 24 minus the bot's
 * 24), so that pair gets a shielded panel instead: the host's 24 cards in the host's order plus
 * the bot's own card, which the host can see anyway. The projection and the guess check both read
 * this function, so the panel and the accepted cards can never differ.
 */

import type { ForeheadMatch, ForeheadPlayer } from '../state/types';

/** The host's own participant row, or null when the host only manages the room. */
export function findForeheadHostPlayer(
  match: ForeheadMatch,
  hostUserId: string,
): ForeheadPlayer | null {
  return match.players.find((player) => player.userId === hostUserId) ?? null;
}

/** The guessable cards of a seat; `hostPlayer` is the participating host, or null. */
export function getForeheadCandidatePanel(
  player: ForeheadPlayer,
  hostPlayer: ForeheadPlayer | null,
): readonly string[] {
  if (player.userId !== null || hostPlayer === null) return player.candidateIds;
  // The place depends on the public seat number alone, never on where any answer lies.
  const place = player.seat % (hostPlayer.candidateIds.length + 1);
  return [
    ...hostPlayer.candidateIds.slice(0, place),
    player.answerId,
    ...hostPlayer.candidateIds.slice(place),
  ];
}
