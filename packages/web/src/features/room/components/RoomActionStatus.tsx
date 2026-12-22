import './RoomActionStatus.css';

import type { NightStepProgress } from '@/features/room/model/nightProgress';
import {
  resolveRoomBoardStatus,
  type RoomBoardStatusInput,
} from '@/features/room/model/resolveRoomBoardStatus';
import {
  AUDIO_WAITING_LABEL,
  type RoomPlayerActionModel,
} from '@/features/room/model/RoomPlayerActions';
import { TESTIDS } from '@/testids';

import { RoomCompactStatus } from './RoomCompactStatus';

/** Progress of the active step sequence: "第n步 / 共m步", an optional label, and a bar. */
function RoomProgressIndicator({ progress }: { readonly progress: NightStepProgress }) {
  const ratio = progress.total > 0 ? progress.current / progress.total : 0;
  return (
    <div className="room-progress" data-testid={TESTIDS.roomProgressIndicator}>
      <div className="room-progress-header">
        <span className="room-progress-step">
          第{progress.current}步 / 共{progress.total}步
        </span>
        {progress.label !== '' && <span className="room-progress-label">{progress.label}</span>}
      </div>
      <div
        className="room-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.current}
      >
        <span className="room-progress-fill" style={{ '--fill-ratio': ratio }} />
      </div>
    </div>
  );
}

/**
 * The room's status. Above the seats it renders exactly one status bar: the game's status (or the
 * shell's phase/lobby status), whose message line the narration notice replaces. Workspace content
 * prints the message and progress as plain lines instead.
 */
export function RoomActionStatus({
  model,
  isAudioPlaying,
  board,
  stepDeadlineAt = null,
}: {
  readonly model: RoomPlayerActionModel;
  readonly isAudioPlaying: boolean;
  readonly board?: RoomBoardStatusInput;
  readonly stepDeadlineAt?: number | null;
}) {
  const message = isAudioPlaying ? AUDIO_WAITING_LABEL : model.message;
  if (board !== undefined) {
    const status = resolveRoomBoardStatus(board, message, isAudioPlaying);
    return (
      <>
        {status !== null && (
          <RoomCompactStatus
            context={status.context}
            message={status.message}
            stepDeadlineAt={isAudioPlaying ? null : stepDeadlineAt}
            progress={status.progress}
            pendingSeats={status.pendingSeats?.seats ?? null}
            {...(status.pendingSeats === null ? {} : { pendingLabel: status.pendingSeats.label })}
            pendingTestId={status.pendingSeats?.testId}
            icon={status.icon}
            notices={status.notices}
            tracks={status.tracks}
            footnote={status.footnote}
            inline={status.inline}
            testId={status.testId}
            contextTestId={status.contextTestId}
            footnoteTestId={status.footnoteTestId}
            statusTestId={isAudioPlaying ? TESTIDS.audioWaitingMessage : TESTIDS.actionMessage}
          />
        )}
        {model.progress !== null && <RoomProgressIndicator progress={model.progress} />}
      </>
    );
  }
  return (
    <>
      {model.progress !== null && <RoomProgressIndicator progress={model.progress} />}
      {message !== null && message.length > 0 && (
        <p
          className="bottom-action-message"
          data-animate="true"
          aria-live="polite"
          data-testid={isAudioPlaying ? TESTIDS.audioWaitingMessage : TESTIDS.actionMessage}
        >
          {message}
        </p>
      )}
    </>
  );
}
