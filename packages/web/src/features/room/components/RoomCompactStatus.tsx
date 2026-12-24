import './RoomCompactStatus.css';

import { ActionArt } from '@/components/ActionArt';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { InkIcon } from '@/components/InkIcon';
import { LEAD_UNIT_CLASS, WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { WholeTermsText } from '@/components/WholeTermsText';
import type {
  RoomBoardStatusModel,
  RoomStatusNotice,
  RoomTrack,
} from '@/features/room/model/RoomBoardStatus';

import { formatPendingSeats } from './PendingSeatsRow';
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
  context,
  message,
  stepDeadlineAt = null,
  progress,
  pendingSeats,
  pendingLabel = '未投票',
  icon,
  notices,
  tracks,
  footnote,
  inline,
  testId,
  statusTestId,
  contextTestId,
  pendingTestId,
  footnoteTestId,
}: {
  readonly context: string | null;
  readonly message: string | null;
  readonly stepDeadlineAt?: number | null;
  readonly progress: RoomBoardStatusModel['progress'];
  readonly pendingSeats: readonly number[] | null;
  readonly pendingLabel?: string;
  readonly icon: IoniconName | null;
  readonly notices: readonly RoomStatusNotice[];
  readonly tracks: readonly RoomTrack[];
  readonly footnote: string | null;
  readonly inline: boolean;
  readonly testId?: string;
  readonly statusTestId: string;
  readonly contextTestId?: string;
  readonly pendingTestId?: string;
  readonly footnoteTestId?: string;
}) {
  const pending = pendingSeats === null ? '' : formatPendingSeats(pendingLabel, pendingSeats);
  const hasMessage = (message !== null && message.length > 0) || stepDeadlineAt !== null;
  return (
    <div className="room-compact-status" data-inline={inline} data-testid={testId}>
      {(context !== null || progress !== null) && (
        <div className="room-compact-status-heading">
          {context !== null && (
            <span className="room-compact-status-context" data-testid={contextTestId}>
              {icon === 'checkbox-outline' ? (
                <ActionArt name="ballot" />
              ) : icon === 'moon-outline' ? (
                <InkIcon name="moon" />
              ) : icon === 'time-outline' ? (
                <InkIcon name="time" />
              ) : (
                icon !== null && <IonIcon name={icon} />
              )}
              {context}
            </span>
          )}
          {progress !== null && (
            <span
              className="room-compact-status-progress"
              data-testid={hasMessage ? undefined : statusTestId}
            >
              {typeof progress === 'string' ? (
                progress
              ) : (
                <StageSettleCountdown deadlineAt={progress.deadlineAt} verb="揭晓" />
              )}
            </span>
          )}
        </div>
      )}
      {hasMessage && (
        <p
          className={`room-compact-status-message ${LEAD_UNIT_CLASS}`}
          aria-live={stepDeadlineAt === null ? 'polite' : 'off'}
          data-testid={statusTestId}
        >
          {message && <WholeTermsText text={message} />}
          {stepDeadlineAt !== null && (
            <>
              {message && ' '}
              <StageSettleCountdown deadlineAt={stepDeadlineAt} />
            </>
          )}
        </p>
      )}
      {pending.length > 0 && (
        <p className={`room-compact-status-message ${LEAD_UNIT_CLASS}`} data-testid={pendingTestId}>
          <WholeTermsText text={pending} />
        </p>
      )}
      {notices.map((notice) => (
        <p className={`room-compact-status-message ${WHOLE_UNIT_CLASS}`} key={notice.key}>
          <WholeTermsText text={notice.text} />
        </p>
      ))}
      {(tracks.length > 0 || footnote !== null) && (
        <div className="room-compact-status-tracks">
          {tracks.length > 0 && <RoomTracks tracks={tracks} />}
          {footnote !== null && (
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
