/** Drawbluff semantic invariants; invalid persisted or evolved states fail explicitly. */

import {
  assertStateIdentity,
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import { isBotOccupant } from '../../../platform/room/seating';
import { isDrawbluffStageComplete, isDrawbluffTimedStage } from '../domain/match';
import {
  type DrawbluffHumanSeat,
  type DrawbluffRoomBase,
  type DrawbluffState,
  isValidDrawbluffConfig,
} from './types';

const invariant: StateInvariant = createStateInvariant('Drawbluff');

/** Validates authoritative state without repairing or dropping submitted content. */
function normalizeDrawbluffRoom<T extends DrawbluffRoomBase>(state: T): T {
  assertStateIdentity(state, 'drawbluff', 'Drawbluff');
  invariant(isValidDrawbluffConfig(state.config), 'configuration');
  const count = state.config.numberOfPlayers;
  const isSeat = (seat: number) => Number.isSafeInteger(seat) && seat >= 0 && seat < count;
  invariant(
    Number.isSafeInteger(state.phaseRevision) && state.phaseRevision >= 0,
    'phase revision',
  );
  invariant(Number.isSafeInteger(state.gameSequence) && state.gameSequence >= 0, 'game sequence');
  invariant(typeof state.xpSettled === 'boolean', 'xp settled flag');
  const entries = Object.entries(state.roster);
  invariant(
    entries.every(
      ([seat, occupant]) =>
        occupant != null &&
        isSeat(Number(seat)) &&
        occupant.seat === Number(seat) &&
        (isBotOccupant(occupant) || occupant.profile.displayName.trim().length > 0),
    ),
    'roster seats',
  );
  const users = entries.filter(
    (entry): entry is [string, DrawbluffHumanSeat] => entry[1] != null && !isBotOccupant(entry[1]),
  );
  invariant(
    new Set(users.map(([, occupant]) => occupant.userId)).size === users.length,
    'duplicate user',
  );
  if (state.phase.kind === 'ended') invariant(state.xpSettled, 'ended settles exactly once');
  return state;
}

export function normalizeDrawbluffState(state: DrawbluffState): DrawbluffState {
  normalizeDrawbluffRoom(state);
  invariant((state.phase.kind === 'lobby') === (state.match === null), 'match lifecycle');
  if (state.match !== null) {
    const { match } = state;
    const timed = state.config.stageLimitSeconds !== null;
    invariant(
      (match.deadlineAt !== null) ===
        (isDrawbluffStageComplete(match) || (timed && isDrawbluffTimedStage(match.stage))),
      'settlement deadline',
    );
    if (!timed) {
      invariant(match.skippedPrompts.length === 0, 'unlimited skipped drawings');
      if (match.stage === 'voting' || match.stage === 'reveal')
        invariant(match.answers.length === match.seats.length - 1, 'missing answers');
      if (match.stage === 'reveal')
        invariant(match.votes.length === match.seats.length - 1, 'missing votes');
    }
    invariant(state.match.seats.length === state.config.numberOfPlayers, 'match player count');
    invariant(
      state.match.seats.every((seat) => state.roster[seat] != null),
      'frozen match roster',
    );
    invariant((state.phase.kind === 'ended') === (state.match.stage === 'ended'), 'match end');
  }
  return state;
}
