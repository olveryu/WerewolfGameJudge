import './RoomTrack.css';

import { useState } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { useOverlayContent } from '@/components/useOverlayContent';
import type {
  RoomTrack,
  RoomTrackCell,
  RoomTrackDetail,
  RoomTrackDot,
} from '@/features/room/model/RoomBoardStatus';

import { PublicSeatFace } from './PublicSeatFace';

type CellsTrack = Extract<RoomTrack, { readonly layout: 'cells' }>;
type DotsTrack = Extract<RoomTrack, { readonly layout: 'dots' }>;
type LineupTrack = Extract<RoomTrack, { readonly layout: 'lineup' }>;

function TrackLineup({ track }: { readonly track: LineupTrack }) {
  const leader = (
    <span className="room-track-leader">
      <PublicSeatFace player={track.leader} />
    </span>
  );
  const positions = track.positions.map(({ key, label }) => (
    <span className="room-track-position" key={key}>
      {label ?? <InkIcon name="profile" />}
    </span>
  ));
  if (track.positionsLabel !== undefined) {
    return (
      <div className="room-track-roster" role="img" aria-label={track.accessibleLabel}>
        <span className="room-track-column">
          {leader}
          {track.heading}
        </span>
        <InkIcon name="next" />
        <span className="room-track-column">
          <span className="room-track-positions">{positions}</span>
          {track.positionsLabel}
        </span>
      </div>
    );
  }
  return (
    <div className="room-track-lineup" role="img" aria-label={track.accessibleLabel}>
      {track.illustration !== null && (
        <InkWash src={track.illustration} className="room-track-art" />
      )}
      <div className="room-track-party">
        <strong>{track.heading}</strong>
        <div className="room-track-positions">
          {leader}
          <InkIcon name="next" />
          {positions}
        </div>
      </div>
    </div>
  );
}

/** A round board space: one value inside, a rule fact under it; a settled space is filled. */
function TrackSpace({
  cell,
  settlement,
  onOpenDetail,
}: {
  readonly cell: RoomTrackCell;
  readonly settlement: CellsTrack['settlement'];
  readonly onOpenDetail: (detail: RoomTrackDetail) => void;
}) {
  const detail = cell.detail;
  const face = cell.illustration ? (
    <span className="room-track-card" aria-hidden>
      <InkWash src={cell.illustration} />
      <span>{cell.value}</span>
    </span>
  ) : (
    <>
      <span aria-hidden>{cell.value}</span>
      {(cell.state === 'success' || cell.state === 'fail') && (
        <InkIcon
          name={
            settlement === 'enactment' ? 'papers' : cell.state === 'success' ? 'check' : 'close'
          }
          className="room-track-outcome"
        />
      )}
    </>
  );
  return (
    <li className="room-track-slot">
      {detail === null ? (
        <span
          className="room-track-cell"
          role="img"
          data-state={cell.state}
          aria-label={cell.accessibleLabel}
        >
          {face}
        </span>
      ) : (
        <button
          type="button"
          className="room-track-cell"
          data-state={cell.state}
          aria-label={`${cell.accessibleLabel}，查看规则`}
          aria-haspopup="dialog"
          onClick={() => onOpenDetail(detail)}
        >
          {face}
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
        <TrackSpace
          key={cell.key}
          cell={cell}
          settlement={track.settlement}
          onOpenDetail={onOpenDetail}
        />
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
    >
      {(dot.state === 'success' || dot.state === 'fail') && (
        <InkIcon name={dot.state === 'success' ? 'check' : 'close'} />
      )}
    </li>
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
export function RoomTracks({
  tracks,
  brief = false,
  annotation,
}: {
  readonly tracks: readonly RoomTrack[];
  readonly brief?: boolean;
  readonly annotation?: string | null;
}) {
  const [openDetail, setOpenDetail] = useState<RoomTrackDetail | null>(null);
  const shownDetail = useOverlayContent(openDetail);
  const annotatedTrack = tracks.find((track) => track.layout === 'cells');
  return (
    <>
      <div className="room-track-group" data-annotated={brief}>
        {tracks.map((track) => (
          // Each track shows whole at a scroller's edge (scrollEdge.ts).
          <div
            className={`room-track ${WHOLE_UNIT_CLASS}`}
            key={track.key}
            data-layout={track.layout}
          >
            {track.layout !== 'lineup' && !(brief && track.layout === 'cells') && (
              <p className="room-track-heading">{track.heading}</p>
            )}
            {track.layout === 'lineup' ? (
              <TrackLineup track={track} />
            ) : track.layout === 'dots' ? (
              <TrackDots track={track} />
            ) : (
              <TrackCells track={track} onOpenDetail={setOpenDetail} />
            )}
            {track === annotatedTrack && annotation && (
              <span className="room-track-annotation">{annotation}</span>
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
          <div className="room-track-detail">
            <div className="ink-note">
              <strong className="ink-focus">{shownDetail.content.focus}</strong>
            </div>
            <ul className="ink-ticks" role="list">
              {shownDetail.content.instructions.map((instruction) => (
                <li key={instruction}>
                  <span>{instruction}</span>
                </li>
              ))}
            </ul>
            {shownDetail.content.aside !== null && (
              <p className="ink-aside">{shownDetail.content.aside}</p>
            )}
          </div>
        </InfoSheet>
      )}
    </>
  );
}
