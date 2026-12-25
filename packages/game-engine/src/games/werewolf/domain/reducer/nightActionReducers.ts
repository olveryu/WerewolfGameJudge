/**
 * Night boundary reducers — entering the night and writing its outcome.
 *
 * Pure functions: (state, action) => newState. Everything that happens
 * inside the night lives in `nightState` and evolves through night events.
 */

import { getHumanSeatMap } from '../../../../platform/room/seating';
import { enterFirstDay } from '../matchFlow';
import { GameStatus } from '../models';
import type { GameState } from '../protocol/types';
import type { EndNightAction, StartNightAction } from './types';

/** Start night (set the initial night step, clear actions/results). */
export function handleStartNight(state: GameState, _action: StartNightAction): GameState {
  return {
    ...state,
    status: GameStatus.Ongoing,
    startingParticipants: Object.values(
      getHumanSeatMap(state.roster, Object.keys(state.players).length),
    ).map((occupant) => ({ userId: occupant.userId, seat: occupant.seat })),
    // The night itself arrives with the following `initialized` night event.
    nightState: null,
  };
}

/** Publish the resolved night without deciding a winner. */
export function handleEndNight(state: GameState, action: EndNightAction): GameState {
  const { deaths, deathReasons } = action.payload;
  return {
    ...state,
    ...enterFirstDay(state),
    lastNightDeaths: deaths,
    deathReasons,
    sheriffElectionResult: undefined,
    // Clear step state and audio state when night ends.
    isAudioPlaying: false,
  };
}
