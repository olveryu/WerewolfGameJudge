/** The one deal of a game: distinct answers, shared distractors, a drawn first seat and its turn. */

import { randomIntInclusive, type Rng, shuffleArray } from '../../../platform/random';
import type { RoomHumanSeat } from '../../../platform/room/roster';
import { type BotSeatOccupant, isBotOccupant } from '../../../platform/room/seating';
import { FOREHEAD_DISTRACTOR_COUNT, type ForeheadMatch, type ForeheadPlayer } from '../state/types';
import { type ForeheadCard, type ForeheadTheme, isDistinctForeheadDeck } from './cards';
import { beginForeheadTurn } from './turn';

export interface ForeheadDealInput {
  readonly themes: readonly ForeheadTheme[];
  /** The cards of every chosen pack; each card is as likely to be drawn as any other. */
  readonly deck: readonly ForeheadCard[];
  /** Every seat of the full table, ascending. */
  readonly occupants: readonly (RoomHumanSeat | BotSeatOccupant)[];
  /**
   * Where the cards come from. A game draws from the platform's secure source: a player sees the
   * order of 24 cards and everyone else's identity, which is enough to search a 32-bit seeded
   * sequence for the one that also names their own card.
   */
  readonly rng: Rng;
  readonly startedAt: number;
}

/**
 * Draws N + 23 cards once: the first N are the seats' answers and the rest are shared by every
 * seat, so any two seats differ in exactly one card. Pool, first seat and each hand are drawn
 * separately.
 * @returns null when the packs cannot serve this table.
 */
export function dealForeheadMatch(input: ForeheadDealInput): ForeheadMatch | null {
  const { themes, deck, occupants, rng } = input;
  const poolSize = occupants.length + FOREHEAD_DISTRACTOR_COUNT;
  if (occupants.length === 0 || deck.length < poolSize || !isDistinctForeheadDeck(deck)) {
    return null;
  }
  const pool = shuffleArray(
    deck.map((card) => card.id),
    rng,
  ).slice(0, poolSize);
  const distractors = pool.slice(occupants.length);
  const players = occupants.map((occupant, index): ForeheadPlayer => {
    const answerId = pool[index]!;
    return {
      seat: occupant.seat,
      userId: isBotOccupant(occupant) ? null : occupant.userId,
      profile: isBotOccupant(occupant) ? null : occupant.profile,
      answerId,
      candidateIds: shuffleArray([answerId, ...distractors], rng),
      wrongIds: [],
      askCount: 0,
      solvedLap: null,
      hasSurrendered: false,
      isRemoved: false,
    };
  });
  const seats = players.map((player) => player.seat);
  const first = randomIntInclusive(0, seats.length - 1, rng);
  const order = [...seats.slice(first), ...seats.slice(0, first)];
  return beginForeheadTurn({
    themes,
    startedAt: input.startedAt,
    players,
    order,
    cursor: 0,
    lap: 1,
    turnSequence: 1,
  });
}
