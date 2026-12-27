import './RoomCompactStatus.css';

import compass from '@/assets/journal/compass.svg';
import flag from '@/assets/journal/flag.svg';
import pines from '@/assets/journal/pines.svg';
import { ActionArt } from '@/components/ActionArt';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { LEAD_UNIT_CLASS, WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { WholeTermsText } from '@/components/WholeTermsText';
import type {
  RoomBoardStatusModel,
  RoomStatusNotice,
  RoomTrack,
} from '@/features/room/model/RoomBoardStatus';

import { PendingSeatsRow } from './PendingSeatsRow';
import { RoomCount } from './RoomCount';
import { RoomTracks } from './RoomTracks';
import { StageSettleCountdown } from './StageSettleCountdown';

/**
 * The room's one status bar above the seat board, rendered only by `RoomActionStatus` and drawn
 * entirely from data.
 *
 * `statusTestId` marks the one status line: the message when there is one, otherwise the
 * progress. Callers never choose which element carries it.
 */
export function RoomCompactStatus({
  paper,
  context,
  contextHeading,
  headingEmblem,
  message,
  stepDeadlineAt = null,
  progress,
  primaryTally,
  pendingSeats,
  icon,
  notices,
  tracks,
  footnote,
  testId,
  statusTestId,
  contextTestId,
  footnoteTestId,
}: {
  readonly paper?: RoomBoardStatusModel['paper'];
  readonly context: string | null;
  readonly contextHeading?: string;
  readonly headingEmblem?: string;
  readonly message: string | null;
  readonly stepDeadlineAt?: number | null;
  readonly progress: RoomBoardStatusModel['progress'];
  readonly primaryTally?: boolean;
  readonly pendingSeats: RoomBoardStatusModel['pendingSeats'];
  readonly icon: IoniconName | null;
  readonly notices: readonly RoomStatusNotice[];
  readonly tracks: readonly RoomTrack[];
  readonly footnote: string | null;
  readonly testId?: string;
  readonly statusTestId: string;
  readonly contextTestId?: string;
  readonly footnoteTestId?: string;
}) {
  const pending =
    pendingSeats && pendingSeats.seats.length > 0 ? <PendingSeatsRow {...pendingSeats} /> : null;
  const hasMessage = (message !== null && message.length > 0) || stepDeadlineAt !== null;
  const brief = paper?.kind === 'brief';
  const annotateTrack = brief && tracks.some((track) => track.layout === 'cells');
  const tally = progress !== null && (
    <span
      className="room-compact-status-progress"
      data-testid={hasMessage ? undefined : statusTestId}
    >
      {typeof progress === 'string' ? (
        progress
      ) : 'deadlineAt' in progress ? (
        <StageSettleCountdown deadlineAt={progress.deadlineAt} verb="揭晓" />
      ) : (
        <RoomCount {...progress} />
      )}
    </span>
  );
  const header = (
    <>
      {(context !== null || (progress !== null && !primaryTally)) && (
        <div className={`room-compact-status-heading ${LEAD_UNIT_CLASS}`}>
          {context !== null && (
            <span className="room-compact-status-context" data-testid={contextTestId}>
              {headingEmblem ? (
                <InkWash src={headingEmblem} className="room-compact-status-emblem" />
              ) : brief || paper?.verdict ? null : icon === 'checkbox-outline' ? (
                <ActionArt name="ballot" />
              ) : icon === 'moon-outline' ? (
                <InkIcon name="moon" />
              ) : icon === 'time-outline' ? (
                <InkIcon name="time" />
              ) : (
                icon !== null && <IonIcon name={icon} />
              )}
              {contextHeading ? (
                <span className="room-status-caption">
                  <small>{contextHeading}</small>
                  <strong>{context}</strong>
                </span>
              ) : (
                context
              )}
            </span>
          )}
          {!brief && !primaryTally && tally}
        </div>
      )}
      {paper?.verdict && <strong>{paper.verdict.reason}</strong>}
      {(primaryTally || hasMessage) && (
        <p
          className={`room-compact-status-message ${LEAD_UNIT_CLASS}`}
          aria-live={stepDeadlineAt === null ? 'polite' : 'off'}
          data-testid={primaryTally ? undefined : statusTestId}
        >
          {primaryTally && tally}
          {message && <WholeTermsText text={message} />}
          {stepDeadlineAt !== null && (
            <>
              {message && ' '}
              <StageSettleCountdown deadlineAt={stepDeadlineAt} />
            </>
          )}
        </p>
      )}
      {brief && (paper.hint || progress !== null || pending) && (
        <div className="room-compact-status-detail">
          {paper.hint}
          {tally}
          {pending}
        </div>
      )}
      {!brief && pending}
    </>
  );
  return (
    <div className="room-compact-status" data-paper={paper?.kind} data-testid={testId}>
      {brief ? (
        <div className="room-compact-status-brief">
          {paper.drawing ? (
            <ActionArt name={paper.drawing} className="room-compact-status-flag" />
          ) : (
            <InkWash src={paper.illustration ?? flag} className="room-compact-status-flag" />
          )}
          <div>{header}</div>
          <InkWash
            src={paper.landscape ?? compass}
            className={paper.landscape ? 'room-status-landscape' : 'room-compact-status-compass'}
          />
        </div>
      ) : paper?.kind === 'result' ? (
        <div className="room-compact-status-result ink-scene" data-verdict={paper.verdict?.tone}>
          <InkWash
            src={paper.landscape ?? pines}
            className={paper.landscape ? 'room-status-landscape' : 'ink-landscape'}
          />
          {header}
        </div>
      ) : (
        header
      )}
      {notices.map((notice) => (
        <p className={`room-compact-status-message ${WHOLE_UNIT_CLASS}`} key={notice.key}>
          <WholeTermsText text={notice.text} />
        </p>
      ))}
      {(tracks.length > 0 || footnote !== null) && (
        <div className="room-compact-status-tracks">
          {tracks.length > 0 && (
            <RoomTracks tracks={tracks} brief={brief} annotation={brief ? footnote : null} />
          )}
          {!annotateTrack && footnote !== null && (
            <p
              className={`room-compact-status-footnote ${WHOLE_UNIT_CLASS}`}
              data-testid={footnoteTestId}
            >
              <WholeTermsText text={footnote} />
            </p>
          )}
        </div>
      )}
    </div>
  );
}
