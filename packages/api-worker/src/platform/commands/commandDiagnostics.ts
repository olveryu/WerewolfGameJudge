/** Worker-only correlation data. Never log a command, decision, receipt or phase identifier. */
import type { CommonGameLifecycle } from '@game-judge/game-engine/platform/engine';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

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
