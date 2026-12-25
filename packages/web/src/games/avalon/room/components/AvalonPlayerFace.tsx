import './AvalonPlayerFace.css';

import { PublicSeatFace } from '@/features/room/components/PublicSeatFace';
import {
  requireSeatPlayer,
  type RoomSeatDataSource,
} from '@/features/room/model/RoomSeatDataSource';

export function AvalonPlayerFace({
  source,
  seat,
}: {
  readonly source: RoomSeatDataSource;
  readonly seat: number;
}) {
  return (
    <span className="avalon-player-face" aria-hidden>
      <PublicSeatFace player={requireSeatPlayer(source, seat)} />
    </span>
  );
}
