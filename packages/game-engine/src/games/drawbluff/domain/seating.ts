/** Lobby-only Drawbluff seating over the shared room-command skeleton. */

import { type CommandContext, reject } from '../../../platform/engine';
import { decideRoomCommands } from '../../../platform/room/roomCommands';
import type { DrawbluffCommand } from '../commands/types';
import {
  DRAWBLUFF_CONFIG_SCHEMA,
  type DrawbluffState,
  isValidDrawbluffConfig,
} from '../state/types';
import { commitDrawbluff, DRAWBLUFF_REASONS, type DrawbluffDecision } from './decision';

type RoomCommand = Extract<
  DrawbluffCommand,
  { readonly type: `room.${string}` | 'drawbluff.config.update' }
>;

/** Decides lobby and profile changes with authenticated ownership. */
export function decideDrawbluffRoom(
  state: DrawbluffState,
  command: RoomCommand,
  context: CommandContext,
): DrawbluffDecision {
  return decideRoomCommands({
    facts: {
      roster: state.roster,
      seatCount: state.config.numberOfPlayers,
      hostUserId: state.hostUserId,
    },
    command,
    context,
    options: {
      lobbyRejection: state.phase.kind !== 'lobby' ? reject(DRAWBLUFF_REASONS.phase) : null,
      phaseReason: DRAWBLUFF_REASONS.phase,
      configReason: DRAWBLUFF_REASONS.config,
      occupiedReason: DRAWBLUFF_REASONS.occupied,
      profileLanding: { kind: 'rosterChange' },
      resolveConfigFacts: (resolved) =>
        resolved.type === 'drawbluff.config.update'
          ? {
              invalidReason: isValidDrawbluffConfig(resolved.config)
                ? null
                : DRAWBLUFF_REASONS.config,
              newSeatCount: resolved.config.numberOfPlayers,
              configUpdate: {
                schema: DRAWBLUFF_CONFIG_SCHEMA,
                next: resolved.config,
                current: state.config,
              },
              buildEvent: () => ({
                type: 'drawbluff.config.updated',
                config: { ...resolved.config },
              }),
            }
          : null,
      buildSeatsChangedEvent: (changes) => ({ type: 'drawbluff.seats.changed', changes }),
      commit: commitDrawbluff,
    },
  });
}
