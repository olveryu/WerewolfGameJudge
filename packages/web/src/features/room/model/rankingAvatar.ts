import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { getRoomOccupantAvatarSeed } from './RoomOccupant';
import type { RoomSeatDataSource } from './RoomSeatDataSource';

/** Avatar facts of the seated player, from the room roster. `RoomRanking` imports this type. */
export interface RoomRankingAvatar {
  readonly seed: string;
  readonly url: string | null;
}

/** The seated player's avatar facts for a ranking row; an empty seat in a ranking is a broken contract. */
export function toRankingAvatar(
  source: RoomSeatDataSource,
  seat: number,
  game: GameType,
): RoomRankingAvatar {
  const { player } = source.getSeat(seat);
  if (player === null)
    throw new Error(`[FAIL-FAST] ranking(avatar:${game}): seat ${seat} has no player`);
  // Same reading as the seat tile: no upload means the generated avatar.
  return { seed: getRoomOccupantAvatarSeed(player.occupant), url: player.avatarUrl ?? null };
}
