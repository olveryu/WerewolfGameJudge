import './RoomActionStatus.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { ActionArt } from '@/components/ActionArt';
import { InkWash } from '@/components/InkWash';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import type { ViewingProgress } from '@/features/room/model/hostManagementActions';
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
import { RoomCount } from './RoomCount';

export interface RoomIdentityBoard {
  /** Only numbered seats at the viewing checkpoint have a tally. */
  readonly progress: ViewingProgress | null;
}

/** The same public header for numbered seats and a free-form identity roster. */
export function RoomBoardHeader({
  gameType,
  model,
  isAudioPlaying,
  board,
  identityBoard,
  stepDeadlineAt,
}: {
  readonly gameType: GameType;
  readonly model: RoomPlayerActionModel;
  readonly isAudioPlaying: boolean;
  readonly board: RoomBoardStatusInput;
  readonly identityBoard?: RoomIdentityBoard | null;
  readonly stepDeadlineAt?: number | null;
}) {
  const illustrated =
    identityBoard != null || board.lobbyTitle !== null || board.lobbyDetail !== null;
  const progress = identityBoard?.progress;
  const awaited =
    progress &&
    model.actions.find(
      (action) => action.slot?.kind === 'identity' && action.standing === 'awaited',
    );
  const message = model.message ?? (awaited ? `请点击「${awaited.label}」` : null);
  return (
    <div
      className="room-board-status"
      data-lobby={illustrated ? (identityBoard ? 'ink' : 'paper') : undefined}
      data-testid={TESTIDS.roomBoardStatus}
    >
      <RoomActionStatus
        model={{ ...model, message }}
        isAudioPlaying={isAudioPlaying}
        stepDeadlineAt={stepDeadlineAt}
        board={
          identityBoard
            ? {
                ...board,
                lobbyDetail: progress
                  ? {
                      label: '已查看',
                      current: progress.viewedCount,
                      total: progress.totalSeats,
                      unit: '人',
                    }
                  : board.lobbyDetail,
                icon: null,
                scene: undefined,
              }
            : board
        }
      />
      {illustrated && <InkWash className="room-lobby-art" src={gameGuideCover(gameType)} />}
    </div>
  );
}

/** The marker spans the first and last step; the accessible value is one-based. */
function RoomProgressIndicator({
  progress,
  showLabel = true,
}: {
  readonly progress: NightStepProgress;
  readonly showLabel?: boolean;
}) {
  const { current, total, label } = progress;
  if (total <= 1) return null;
  return (
    <div className="room-progress" data-testid={TESTIDS.roomProgressIndicator}>
      <progress
        className="visually-hidden"
        aria-label={label || '夜间进度'}
        aria-valuetext={`第 ${current} 步，共 ${total} 步`}
        value={current}
        max={total}
      />
      {showLabel && label && <span aria-hidden>{label}</span>}
      <span
        className="room-progress-track"
        aria-hidden
        style={{ '--fill-ratio': (current - 1) / (total - 1) }}
      />
      <span aria-hidden>
        <RoomCount current={current} total={total} unit="步" />
      </span>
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
        stepDeadlineAt={isAudioPlaying ? null : stepDeadlineAt}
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
            {night && night.total > 1 && (
              <div className="room-night-step">
                <RoomProgressIndicator progress={night} showLabel={false} />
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
