/** Applies Drawbluff domain events; reset paths clear all game-owned state. */

import { applyRosterChanges } from '../../../platform/room/seating';
import type { DrawbluffState } from '../state/types';
import type { DrawbluffEvent } from './decision';

/** Resets mutable game data while preserving room configuration and seats. */
function resetDrawbluffGame(state: DrawbluffState): DrawbluffState {
  return {
    ...state,
    phase: { kind: 'lobby' },
    phaseRevision: state.phaseRevision + 1,
    xpSettled: false,
    match: null,
  };
}

/** Evolves a committed domain event without persistence or broadcasts. */
export function evolveDrawbluffState(state: DrawbluffState, event: DrawbluffEvent): DrawbluffState {
  const bumped = { ...state, phaseRevision: state.phaseRevision + 1 };
  switch (event.type) {
    case 'drawbluff.seats.changed':
      return { ...bumped, roster: applyRosterChanges(state.roster, event.changes) };
    case 'drawbluff.config.updated':
      return { ...bumped, config: event.config };
    case 'drawbluff.game.started':
      return {
        ...resetDrawbluffGame(state),
        phaseRevision: state.phaseRevision + 1,
        phase: { kind: 'playing' },
        gameSequence: event.gameSequence,
        match: event.match,
      };
    case 'drawbluff.game.updated':
      return { ...bumped, match: event.match };
    case 'drawbluff.game.ended': {
      if (state.phase.kind === 'ended') return state;
      return { ...bumped, phase: { kind: 'ended' }, xpSettled: true, match: event.match };
    }
    case 'drawbluff.game.returnedToLobby':
      return resetDrawbluffGame(state);
  }
}
