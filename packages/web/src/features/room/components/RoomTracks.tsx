import './RoomTrack.css';

import { useState } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import { WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { useOverlayContent } from '@/components/useOverlayContent';
import type {
  RoomTrack,
  RoomTrackCell,
  RoomTrackDetail,
  RoomTrackDot,
} from '@/features/room/model/RoomBoardStatus';

type CellsTrack = Extract<RoomTrack, { readonly layout: 'cells' }>;
type DotsTrack = Extract<RoomTrack, { readonly layout: 'dots' }>;

/** A round board space: one value inside, a rule fact under it; a settled space is filled. */
function TrackSpace({
  cell,
  onOpenDetail,
}: {
  readonly cell: RoomTrackCell;
  readonly onOpenDetail: (detail: RoomTrackDetail) => void;
}) {
  const detail = cell.detail;
  return (
    <li className="room-track-slot">
      {detail === null ? (
        <span
          className="room-track-cell"
          role="img"
          data-state={cell.state}
          aria-label={cell.accessibleLabel}
        >
          <span aria-hidden>{cell.value}</span>
        </span>
      ) : (
        <button
          type="button"
          className="room-track-cell"
          data-state={cell.state}
          aria-label={`${cell.accessibleLabel}，查看规则`}
          onClick={() => onOpenDetail(detail)}
        >
          <span aria-hidden>{cell.value}</span>
        </button>
      )}
      {cell.caption !== null && (
        <span className="room-track-caption" aria-hidden>
          {cell.caption}
        </span>
      )}
    </li>
  );
}

function TrackCells({
  track,
  onOpenDetail,
}: {
  readonly track: CellsTrack;
  readonly onOpenDetail: (detail: RoomTrackDetail) => void;
}) {
  return (
    <ol className="room-track-cells" aria-label={track.accessibleLabel}>
      {track.cells.map((cell) => (
        <TrackSpace key={cell.key} cell={cell} onOpenDetail={onOpenDetail} />
      ))}
    </ol>
  );
}

function TrackDot({ dot }: { readonly dot: RoomTrackDot }) {
  return (
    <li
      className="room-track-dot"
      data-state={dot.state}
      role="img"
      aria-label={dot.accessibleLabel}
    />
  );
}

function TrackDots({ track }: { readonly track: DotsTrack }) {
  return (
    <div className="room-track-dots">
      <ol className="room-track-dot-list" aria-label={track.accessibleLabel}>
        {track.dots.map((dot) => (
          <TrackDot key={dot.key} dot={dot} />
        ))}
      </ol>
      <span>{track.summary}</span>
    </div>
  );
}

/** Public tracks drawn from data; a cell with a detail opens its read-only rule explanation. */
export function RoomTracks({ tracks }: { readonly tracks: readonly RoomTrack[] }) {
  const [openDetail, setOpenDetail] = useState<RoomTrackDetail | null>(null);
  const shownDetail = useOverlayContent(openDetail);
  return (
    <>
      <div className="room-track-group">
        {tracks.map((track) => (
          // Each track shows whole at a scroller's edge (scrollEdge.ts).
          <div className={`room-track ${WHOLE_UNIT_CLASS}`} key={track.key}>
            <p className="room-track-heading">{track.heading}</p>
            {track.layout === 'dots' ? (
              <TrackDots track={track} />
            ) : (
              <TrackCells track={track} onOpenDetail={setOpenDetail} />
            )}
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
