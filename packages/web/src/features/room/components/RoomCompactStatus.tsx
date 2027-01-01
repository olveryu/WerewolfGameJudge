import './RoomCompactStatus.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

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
import { RoomBanner } from './RoomBanner';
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
  gameType,
  ink,
  paper,
  context,
  contextHeading,
  headingEmblem,
  message,
  stepDeadlineAt = null,
  progress,
  primaryTally,
  isResult,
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
  readonly gameType?: GameType;
  readonly ink?: boolean;
  readonly paper?: RoomBoardStatusModel['paper'];
  readonly context: string | null;
  readonly contextHeading?: string;
  readonly headingEmblem?: string;
  readonly message: RoomBoardStatusModel['message'];
  readonly stepDeadlineAt?: number | null;
  readonly progress: RoomBoardStatusModel['progress'];
  readonly primaryTally?: boolean;
  readonly isResult?: boolean;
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
  const contextIsTitle =
    context !== null && !primaryTally && (isResult || paper?.verdict !== undefined || !hasMessage);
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
            <span
              className="room-compact-status-context"
              data-testid={contextTestId}
              data-title={contextIsTitle || undefined}
            >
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
      {paper?.verdict && <span>{paper.verdict.reason}</span>}
      {(primaryTally || hasMessage) && (
        <p
          className={`room-compact-status-message ${LEAD_UNIT_CLASS}`}
          data-title={!contextIsTitle || undefined}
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
    </>
  );
  const art = paper?.illustration ?? paper?.landscape;
  return (
    <div className="room-compact-status" data-banner={gameType} data-testid={testId}>
      {gameType ? (
        <RoomBanner
          gameType={gameType}
          ink={ink}
          art={
            paper?.drawing ? (
              <ActionArt name={paper.drawing} className="room-lobby-art" />
            ) : art ? (
              <InkWash src={art} className="room-lobby-art" />
            ) : undefined
          }
        >
          <div className="room-banner-copy">{header}</div>
        </RoomBanner>
      ) : (
        header
      )}
      {brief && (paper.hint || progress !== null || pending) && (
        <div className="room-compact-status-detail">
          {paper.hint}
          {tally}
          {pending}
        </div>
      )}
      {!brief && pending}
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
