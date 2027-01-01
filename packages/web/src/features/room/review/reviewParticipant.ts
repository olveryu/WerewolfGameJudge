import { type RoomSeatSourceOccupant, rosterSeatPlayer } from '../model/createRoomSeatDataSource';
import { rankingAvatarForPlayer } from '../model/rankingAvatar';

/** Resolve both visible fields from the same occupied seat in the reviewed round. */
export function reviewParticipant(
  occupant: RoomSeatSourceOccupant | null | undefined,
  seat: number,
  game: string,
) {
  if (!occupant) throw new Error(`[FAIL-FAST] ${game} review seat ${seat} holds no player`);
  const player = rosterSeatPlayer(occupant, seat);
  return { name: player.displayName, avatar: rankingAvatarForPlayer(player) };
}
