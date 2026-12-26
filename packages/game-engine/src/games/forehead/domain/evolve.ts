/** Applies Forehead domain events; every reset clears all game-owned state. */

import type { RoomHumanSeat } from '../../../platform/room/roster';
import {
  applyRosterChanges,
  isBotOccupant,
  type RosterChange,
} from '../../../platform/room/seating';
import type { ForeheadMatch, ForeheadPlayer, ForeheadState } from '../state/types';
import type { ForeheadEvent } from './decision';
import { beginForeheadTurn } from './turn';

function requireMatch(state: ForeheadState, event: ForeheadEvent): ForeheadMatch {
  if (state.phase.kind !== 'playing') {
    throw new Error(`[FAIL-FAST] ${event.type} applied in phase ${state.phase.kind}`);
  }
  return state.phase.match;
}

function withMatch(state: ForeheadState, match: ForeheadMatch): ForeheadState {
  return { ...state, phase: { kind: 'playing', match } };
}

function updatePlayer(
  match: ForeheadMatch,
  seat: number,
  update: (player: ForeheadPlayer) => ForeheadPlayer,
): ForeheadMatch {
  return {
    ...match,
    players: match.players.map((player) => (player.seat === seat ? update(player) : player)),
  };
}

/** During a game the only roster change is a profile refresh; the frozen row follows it. */
function refreshProfiles(
  state: ForeheadState,
  changes: readonly RosterChange<RoomHumanSeat>[],
): ForeheadState {
  if (state.phase.kind !== 'playing') return state;
  let { match } = state.phase;
  for (const { next } of changes) {
    if (next === null || isBotOccupant(next)) continue;
    match = updatePlayer(match, next.seat, (player) => ({ ...player, profile: next.profile }));
  }
  return withMatch(state, match);
}

/** Evolves a committed domain event without persistence or broadcasts. */
export function evolveForeheadState(state: ForeheadState, event: ForeheadEvent): ForeheadState {
  const bumped = { ...state, phaseRevision: state.phaseRevision + 1 };
  switch (event.type) {
    case 'forehead.seats.changed':
      return refreshProfiles(
        { ...bumped, roster: applyRosterChanges(state.roster, event.changes) },
        event.changes,
      );
    case 'forehead.config.updated':
      return { ...bumped, config: event.config };
    case 'forehead.game.started':
      return {
        ...bumped,
        gameSequence: event.gameSequence,
        phase: { kind: 'playing', match: event.match },
        xpSettled: false,
      };
    case 'forehead.card.missed':
      return withMatch(
        bumped,
        updatePlayer(requireMatch(state, event), event.seat, (player) => ({
          ...player,
          wrongIds: [...player.wrongIds, event.cardId],
        })),
      );
    case 'forehead.card.solved': {
      const match = requireMatch(state, event);
      return withMatch(
        bumped,
        updatePlayer(match, event.seat, (player) => ({ ...player, solvedLap: match.lap })),
      );
    }
    case 'forehead.player.surrendered':
      return withMatch(
        bumped,
        updatePlayer(requireMatch(state, event), event.seat, (player) => ({
          ...player,
          hasSurrendered: true,
        })),
      );
    case 'forehead.player.removed': {
      const previous = state.roster[event.seat];
      if (previous == null) throw new Error(`[FAIL-FAST] Forehead seat ${event.seat} is empty`);
      const cleared = {
        ...bumped,
        roster: applyRosterChanges(state.roster, [{ seat: event.seat, previous, next: null }]),
      };
      return state.phase.kind === 'playing'
        ? withMatch(
            cleared,
            updatePlayer(state.phase.match, event.seat, (player) => ({
              ...player,
              isRemoved: true,
            })),
          )
        : cleared;
    }
    case 'forehead.turn.advanced': {
      const match = requireMatch(state, event);
      return withMatch(
        bumped,
        beginForeheadTurn({
          ...match,
          cursor: event.cursor,
          lap: event.lap,
          turnSequence: match.turnSequence + 1,
        }),
      );
    }
    case 'forehead.game.ended':
      return { ...bumped, phase: { kind: 'ended', result: event.result }, xpSettled: true };
    case 'forehead.game.returnedToLobby':
      return {
        ...bumped,
        phase: { kind: 'lobby', endedWithoutSolver: event.endedWithoutSolver },
        xpSettled: false,
      };
  }
}
