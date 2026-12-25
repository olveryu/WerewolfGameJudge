import './RoomActionStatus.css';

import { ActionArt } from '@/components/ActionArt';
import { InkWash } from '@/components/InkWash';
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
    const night = board.scene?.light === 'night' ? model.progress : null;
    const headingEmblem = status?.contextHeading ? board.scene?.emblem : undefined;
    const bar = status !== null && (
      <RoomCompactStatus
        {...status}
        headingEmblem={headingEmblem}
        progress={night ? null : status.progress}
        seatDots={board.scene?.light === 'dawn'}
        stepDeadlineAt={isAudioPlaying ? null : stepDeadlineAt}
        pendingSeats={status.pendingSeats?.seats ?? null}
        {...(status.pendingSeats === null ? {} : { pendingLabel: status.pendingSeats.label })}
        pendingTestId={status.pendingSeats?.testId}
        statusTestId={isAudioPlaying ? TESTIDS.audioWaitingMessage : TESTIDS.actionMessage}
      />
    );
    return (
      <>
        {board.scene && bar ? (
          <div
            className="room-status-scene"
            data-light={board.scene.light}
            data-heading-emblem={headingEmblem ? true : undefined}
          >
            <InkWash className="room-status-scenery" src={board.scene.landscape} />
            {board.scene.gesture && (
              <ActionArt name={board.scene.gesture} className="room-status-gesture" />
            )}
            {board.scene.emblem && !headingEmblem && (
              <InkWash className="room-status-emblem" src={board.scene.emblem} />
            )}
            {bar}
            {night && (
              <div className="room-night-step" data-testid={TESTIDS.roomProgressIndicator}>
                <progress
                  className="room-moon-value"
                  aria-label={night.label}
                  max={night.total}
                  value={night.current}
                />
                第 {night.current} 步 / 共 {night.total} 步
                {typeof status?.progress === 'string' && <small>{status.progress}</small>}
              </div>
            )}
          </div>
        ) : (
          bar
        )}
        {model.progress !== null && !night && <RoomProgressIndicator progress={model.progress} />}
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
