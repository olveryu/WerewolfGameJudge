import './RoomTrack.css';

import { useState } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import { useOverlayContent } from '@/components/useOverlayContent';
import type { RoomTrack, RoomTrackCell } from '@/features/room/model/RoomBoardStatus';

function RoomTrackCellContent({ cell }: { readonly cell: RoomTrackCell }) {
  return (
    <>
      {cell.title !== null && <strong>{cell.title}</strong>}
      {cell.lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </>
  );
}

/** Public tracks drawn from data; a cell with a detail opens its read-only rule explanation. */
export function RoomTracks({ tracks }: { readonly tracks: readonly RoomTrack[] }) {
  const [openDetail, setOpenDetail] = useState<NonNullable<RoomTrackCell['detail']> | null>(null);
  const shownDetail = useOverlayContent(openDetail);
  return (
    <>
      <div className="room-track-group">
        {tracks.map((track) => (
          <div className="room-track" key={track.key}>
            <p className="room-track-heading">{track.heading}</p>
            <ol className="room-track-cells" aria-label={track.accessibleLabel}>
              {track.cells.map((cell) => {
                const detail = cell.detail;
                return (
                  <li key={cell.key}>
                    {detail === undefined ? (
                      <span className="room-track-cell" data-state={cell.state}>
                        <RoomTrackCellContent cell={cell} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="room-track-cell"
                        data-state={cell.state}
                        aria-label={detail.accessibleLabel}
                        onClick={() => setOpenDetail(detail)}
                      >
                        <RoomTrackCellContent cell={cell} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
      {shownDetail.content !== null && (
        <InfoSheet
          open={shownDetail.open}
          title={shownDetail.content.title}
          onClose={() => setOpenDetail(null)}
          onExitComplete={shownDetail.onExitComplete}
          header={{ description: null, closeLabel: `关闭${shownDetail.content.title}` }}
        >
          <p className="room-track-detail">{shownDetail.content.body}</p>
        </InfoSheet>
      )}
    </>
  );
}
