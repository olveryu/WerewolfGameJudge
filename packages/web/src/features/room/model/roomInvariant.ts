import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { InvariantError } from '@/utils/invariantError';

/** Where in a room a model invariant broke: what Sentry filters a room failure by. */
export interface RoomInvariantScope {
  readonly gameType: GameType;
  readonly phase: string;
  /** The game's step inside its phase (`RoomShellModel.step`), or null. */
  readonly step: string | null;
}

/**
 * A broken room model invariant. `message` is stable wording (the Sentry fingerprint);
 * everything that varies goes into the context: the room scope, the rule name and the
 * action keys involved.
 */
export function roomInvariantError(
  message: string,
  scope: RoomInvariantScope,
  rule: string,
  keys: readonly string[],
): InvariantError {
  return new InvariantError(message, {
    game: scope.gameType,
    phase: scope.phase,
    step: scope.step,
    rule,
    keys,
  });
}
