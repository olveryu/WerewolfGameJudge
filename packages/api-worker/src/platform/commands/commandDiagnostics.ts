/** Worker-only correlation data. Never log a command, decision, receipt or phase identifier. */
import type { CommonGameLifecycle } from '@game-judge/game-engine/platform/engine';
import { ROOM_COMMAND_KINDS } from '@game-judge/game-engine/platform/protocol/commands';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { ROOM_REJECTION_CODES } from '@game-judge/game-engine/platform/protocol/reasons';

export interface CommandDiagnostic {
  readonly roomCode: string;
  readonly gameType: GameType;
  readonly revision: number;
  readonly source: 'user' | 'system';
  readonly commandId?: string;
  /** The sending player, for user commands (admin room diagnostics filters by player). */
  readonly userId?: string;
  readonly phaseChanged?: boolean;
  readonly lifecycle?: CommonGameLifecycle;
  readonly quietSuccess?: boolean;
}

/** Public command IDs are client-controlled; only correlate opaque random UUIDs. */
export function publicCommandId(commandId: string): string | undefined {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(commandId)
    ? commandId
    : undefined;
}

/** Validation failures can contain arbitrary input; return only constants, even for replays. */
export function rejectionFacts(gameType: GameType, command: unknown, reason: string) {
  const type =
    typeof command === 'object' && command !== null && 'type' in command ? command.type : null;
  return {
    commandKind:
      ROOM_COMMAND_KINDS.find(
        (kind) => type === `room.${kind}` || type === `${gameType}.${kind}`,
      ) ?? 'other',
    rejectionCode: ROOM_REJECTION_CODES.find((code) => code === reason) ?? 'other',
  };
}
