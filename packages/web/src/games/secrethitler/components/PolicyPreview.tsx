import { RoomTracks } from '@/features/room/components/RoomTracks';

import { previewPolicyTracks } from '../room/secrethitlerRoomTracks';

/** The printed board, not a snapshot of the current policy totals. */
export function PolicyPreview({ playerCount }: { readonly playerCount: number }) {
  return (
    <div className="ink-note">
      <strong className="ink-focus">点政策格查看效果</strong>
      <RoomTracks key={playerCount} tracks={previewPolicyTracks(playerCount)} />
    </div>
  );
}
