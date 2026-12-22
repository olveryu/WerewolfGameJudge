/** The turn ring: who acts now, who acts next, and what a new turn costs. */

import type { ForeheadMatch, ForeheadPlayer } from '../state/types';
import { getForeheadSeatStatus } from './progress';

/** The frozen row of one participating seat; a seat outside the game is a contract breach. */
export function requireForeheadPlayer(match: ForeheadMatch, seat: number): ForeheadPlayer {
  const player = match.players.find((entry) => entry.seat === seat);
  if (player === undefined) throw new Error(`[FAIL-FAST] Forehead seat ${seat} is not in the game`);
  return player;
}

export function getForeheadCurrentSeat(match: ForeheadMatch): number {
  const seat = match.order[match.cursor];
  if (seat === undefined) throw new Error('[FAIL-FAST] Forehead cursor is outside the turn ring');
  return seat;
}

/**
 * Opens the turn the match points at: it counts as asked at once, so the acting seat's question is
 * recorded without a command of its own.
 */
export function beginForeheadTurn(match: ForeheadMatch): ForeheadMatch {
  const seat = getForeheadCurrentSeat(match);
  return {
    ...match,
    players: match.players.map((player) =>
      player.seat === seat ? { ...player, askCount: player.askCount + 1 } : player,
    ),
  };
}

/**
 * How many turns a seat that never stopped guessing has begun: one a lap, the current lap
 * included once the turn has reached the seat.
 */
export function countForeheadTurnsBegun(match: ForeheadMatch, seat: number): number {
  return match.order.indexOf(seat) <= match.cursor ? match.lap : match.lap - 1;
}

export interface ForeheadTurnPosition {
  readonly cursor: number;
  readonly lap: number;
}

/**
 * The next seat still guessing, after at most one trip around the ring. Passing index 0 starts a
 * new lap even when the first seat itself is out. The last guessing seat follows itself.
 */
export function findNextForeheadTurn(match: ForeheadMatch): ForeheadTurnPosition {
  let { cursor, lap } = match;
  for (let step = 0; step < match.order.length; step += 1) {
    cursor = (cursor + 1) % match.order.length;
    if (cursor === 0) lap += 1;
    const player = requireForeheadPlayer(match, match.order[cursor]!);
    if (getForeheadSeatStatus(player) === 'active') return { cursor, lap };
  }
  throw new Error('[FAIL-FAST] Forehead has no seat left to act');
}
