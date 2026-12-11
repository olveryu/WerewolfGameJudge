/** Drawbluff per-seat view model: the stage projection every client renders from. */

import { getBotDisplayName } from '../../../platform/room/getBotDisplayName';
import { buildSeatIdentityView } from '../../../platform/room/seatIdentity';
import { getBotSeats } from '../../../platform/room/seating';
import {
  type DrawbluffPhaseKind,
  type DrawbluffRoomBase,
  type DrawbluffState,
  getDrawbluffUserSeat,
  isDrawbluffOccupiedSeat,
} from '../state/types';
import type { DrawbluffView } from '../state/view';
import { projectDrawbluffMatch } from './matchView';

export interface DrawbluffSeatView {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
}

export interface DrawbluffViewModel {
  readonly phase: DrawbluffPhaseKind;
  readonly mySeat: number | null;
  readonly seats: readonly DrawbluffSeatView[];
}

/**
 * Builds the view model for one viewer.
 * @param viewerSeat Seat of the viewer; null for spectators without a seat.
 */
export function getDrawbluffViewModel(
  state: DrawbluffRoomBase,
  viewerSeat: number | null,
): DrawbluffViewModel {
  const seats: DrawbluffSeatView[] = [];
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    if (!isDrawbluffOccupiedSeat(state, seat)) continue;
    seats.push({ ...buildSeatIdentityView(state.roster, seat, getBotDisplayName) });
  }
  return {
    phase: state.phase.kind,
    mySeat: viewerSeat,
    seats,
  };
}

/** Project secrets for the authenticated player and host-controlled bot seats only. */
export function projectDrawbluffStateForUser(state: DrawbluffState, userId: string): DrawbluffView {
  const seat = getDrawbluffUserSeat(state, userId);
  const controlledSeats = [
    ...(seat === null ? [] : [seat]),
    ...(userId === state.hostUserId ? getBotSeats(state.roster) : []),
  ];
  return {
    ...state,
    match: state.match === null ? null : projectDrawbluffMatch(state.match, controlledSeats),
  };
}
