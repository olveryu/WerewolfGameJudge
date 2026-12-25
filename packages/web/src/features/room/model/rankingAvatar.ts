import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { getRoomOccupantAvatarSeed } from './RoomOccupant';
import type { RoomSeatDataSource, RoomSeatPlayer } from './RoomSeatDataSource';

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
  return rankingAvatarForPlayer(player);
}

/** Use the same generated avatar seed in live rankings and exported rosters. */
export function rankingAvatarForPlayer(
  player: Pick<RoomSeatPlayer, 'occupant' | 'avatarUrl'>,
): RoomRankingAvatar {
  return { seed: getRoomOccupantAvatarSeed(player.occupant), url: player.avatarUrl ?? null };
}
