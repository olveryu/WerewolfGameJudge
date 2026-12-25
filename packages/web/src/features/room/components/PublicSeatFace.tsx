import { ActionArt } from '@/components/ActionArt';
import { Avatar } from '@/components/avatar/Avatar';
import { getRoomOccupantAvatarSeed } from '@/features/room/model/RoomOccupant';
import type { RoomSeatPlayer } from '@/features/room/model/RoomSeatDataSource';

/** Public artwork only; the enclosing diagram supplies the frame and accessible name. */
export function PublicSeatFace({
  player,
}: {
  readonly player: Pick<RoomSeatPlayer, 'occupant' | 'avatarUrl'>;
}) {
  return player.occupant.kind === 'bot' ? (
    <ActionArt name="robot" />
  ) : (
    <Avatar
      userId={getRoomOccupantAvatarSeed(player.occupant)}
      avatarUrl={player.avatarUrl ?? null}
      size="fill"
    />
  );
}
