/** Forehead seating: the shared lobby commands, and the host's removal during or after a game. */

import { type CommandContext, reject, requireHost } from '../../../platform/engine';
import { REASON_SEAT_EMPTY } from '../../../platform/protocol/reasons';
import { decideRoomCommands } from '../../../platform/room/roomCommands';
import { isBotOccupant } from '../../../platform/room/seating';
import type { ForeheadCommand, ForeheadRemoveCommand } from '../commands/types';
import { FOREHEAD_CONFIG_SCHEMA, type ForeheadState, isValidForeheadConfig } from '../state/types';
import {
  commitForehead,
  FOREHEAD_REASONS,
  type ForeheadDecision,
  type ForeheadEffect,
  type ForeheadEvent,
} from './decision';

type RoomCommand = Extract<
  ForeheadCommand,
  { readonly type: `room.${string}` | 'forehead.config.update' }
>;

/** Seats, settings and bots change in the lobby only; a profile may refresh in any phase. */
export function decideForeheadRoom(
  state: ForeheadState,
  command: RoomCommand,
  context: CommandContext,
): ForeheadDecision {
  const isStale =
    state.phase.kind !== 'lobby' ||
    (command.type === 'forehead.config.update' && command.gameSequence !== state.gameSequence);
  return decideRoomCommands({
    facts: {
      roster: state.roster,
      seatCount: state.config.numberOfPlayers,
      hostUserId: state.hostUserId,
    },
    command,
    context,
    options: {
      lobbyRejection: isStale ? reject(FOREHEAD_REASONS.phase) : null,
      phaseReason: FOREHEAD_REASONS.phase,
      configReason: FOREHEAD_REASONS.config,
      occupiedReason: FOREHEAD_REASONS.occupied,
      profileLanding: { kind: 'rosterChange' },
      resolveConfigFacts: (resolved) =>
        resolved.type === 'forehead.config.update'
          ? {
              invalidReason: isValidForeheadConfig(resolved.config)
                ? null
                : FOREHEAD_REASONS.config,
              newSeatCount: resolved.config.numberOfPlayers,
              configUpdate: {
                schema: FOREHEAD_CONFIG_SCHEMA,
                next: resolved.config,
                current: state.config,
              },
              buildEvent: () => ({
                type: 'forehead.config.updated',
                config: { ...resolved.config },
              }),
            }
          : null,
      buildSeatsChangedEvent: (changes) => ({ type: 'forehead.seats.changed', changes }),
      commit: commitForehead,
    },
  });
}

/**
 * The host gate of a removal: right game and phase, someone else's seat, and still the occupant
 * the host confirmed. Null when the seat may be cleared.
 */
export function rejectForeheadRemoval(
  state: ForeheadState,
  command: ForeheadRemoveCommand,
  context: CommandContext,
): ForeheadDecision | null {
  const denied = requireHost<ForeheadEvent, ForeheadEffect>(context, state.hostUserId);
  if (denied !== null) return denied;
  if (command.gameSequence !== state.gameSequence || command.expectedPhase !== state.phase.kind) {
    return reject(FOREHEAD_REASONS.phase);
  }
  const occupant = state.roster[command.seat] ?? null;
  if (occupant === null) return reject(REASON_SEAT_EMPTY);
  const userId = isBotOccupant(occupant) ? null : occupant.userId;
  if (userId !== command.expectedUserId) return reject(FOREHEAD_REASONS.removeTarget);
  if (userId === state.hostUserId) return reject(FOREHEAD_REASONS.removeSelf);
  return null;
}
