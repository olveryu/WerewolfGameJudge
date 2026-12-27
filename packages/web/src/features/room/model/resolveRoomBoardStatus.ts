import type { IoniconName } from '@/components/icons/IonIcon';

import { HOST_ACTION_KEYS, type ViewingProgress } from './hostManagementActions';
import { resolveHostTaskView } from './resolveHostTaskView';
import type { RoomBoardStatusModel, RoomStatusNotice, RoomTrack } from './RoomBoardStatus';
import { resolveRoomKeyState } from './roomKeyState';
import { AUDIO_WAITING_LABEL, type RoomPlayerActionModel } from './RoomPlayerActions';
import type { RoomShellModel } from './RoomShellModel';

type LobbyState =
  | { readonly kind: 'waitingForSeats' | 'otherHost' | 'noAwaitedMove' }
  | { readonly kind: 'blocked'; readonly reason: string | null }
  | { readonly kind: 'ready' | 'busy'; readonly actionKey: string };

function resolveLobbyState(model: RoomShellModel, waitingForSeats: boolean): LobbyState {
  if (waitingForSeats) return { kind: 'waitingForSeats' };
  const task =
    model.hostManagement &&
    resolveHostTaskView(model.hostManagement, {
      gameType: model.gameType,
      phase: model.phase,
      step: model.step,
    });
  if (!model.viewer.isHost) return { kind: 'otherHost' };
  const awaited =
    task?.body.kind === 'moves'
      ? task.body.moves.find((move) => move.standing === 'awaited')
      : undefined;
  if (!awaited) return { kind: 'noAwaitedMove' };
  const state = resolveRoomKeyState(model.commands, awaited.action.press);
  return state.kind === 'blocked' ? state : { kind: state.kind, actionKey: awaited.action.key };
}

/** Numbered tables and free rosters share the current title mapping. */
export function resolveLobbyTitle(model: RoomShellModel, label: string, waitingForSeats: boolean) {
  const state = resolveLobbyState(model, waitingForSeats);
  switch (state.kind) {
    case 'waitingForSeats':
      return '等待玩家入座';
    case 'otherHost':
      return `等待房主${label}`;
    case 'noAwaitedMove':
      return null;
    case 'blocked':
      return state.reason;
    case 'busy':
      return state.actionKey === HOST_ACTION_KEYS.assignRoles ? '正在分配角色…' : '正在启动游戏…';
    case 'ready':
      return state.actionKey === HOST_ACTION_KEYS.assignRoles ? null : `可以${label}`;
  }
}

export interface RoomIdentityBoard {
  /** Only numbered seats at the viewing checkpoint have a tally. */
  readonly progress: ViewingProgress | null;
  readonly isJudge?: boolean;
}

/** Everything the shell knows about the bar above the seats before it is drawn. */
export interface RoomBoardStatusInput {
  readonly isOwnSeat?: boolean;
  readonly identityBoard?: RoomIdentityBoard | null;
  readonly scene?: {
    readonly light: 'night' | 'dawn';
    readonly landscape: string;
    readonly emblem?: string;
    readonly gesture?: 'tap' | 'moon';
  };
  readonly phaseLabel: string | null;
  readonly lobbyTitle: string | null;
  readonly lobbyDetail: RoomBoardStatusModel['progress'];
  readonly icon: IoniconName | null;
  readonly gameStatus: RoomBoardStatusModel | null;
  readonly notices: readonly RoomStatusNotice[];
}

/** The one bar as drawn. */
export interface ResolvedRoomBoardStatus {
  readonly primaryTally: boolean;
  readonly paper?: RoomBoardStatusModel['paper'];
  readonly context: string | null;
  readonly contextHeading?: string;
  readonly message: string | null;
  readonly progress: RoomBoardStatusModel['progress'];
  readonly pendingSeats: RoomBoardStatusModel['pendingSeats'];
  readonly icon: IoniconName | null;
  readonly notices: readonly RoomStatusNotice[];
  readonly tracks: readonly RoomTrack[];
  readonly footnote: string | null;
  readonly testId?: string;
  readonly contextTestId?: string;
  readonly footnoteTestId?: string;
}

/** A game board owns its message even when empty. Narration keeps public reveal deadlines only. */
export function resolveRoomBoardStatus(
  board: RoomBoardStatusInput,
  model: RoomPlayerActionModel,
  isAudioPlaying: boolean,
  stepDeadlineAt: number | null,
) {
  const { gameStatus, identityBoard } = board;
  const viewing = identityBoard?.progress;
  const personal = viewing != null && board.isOwnSeat === true && !identityBoard?.isJudge;
  const scene = identityBoard ? undefined : board.scene;
  const message = isAudioPlaying
    ? AUDIO_WAITING_LABEL
    : gameStatus !== null
      ? gameStatus.message
      : board.lobbyDetail !== null
        ? board.lobbyTitle
        : (board.lobbyTitle ?? model.message);
  const progress: RoomBoardStatusModel['progress'] =
    gameStatus !== null
      ? gameStatus.progress
      : personal && message !== null
        ? null
        : viewing
          ? { label: '已查看', current: viewing.viewedCount, total: viewing.totalSeats, unit: '人' }
          : board.lobbyDetail;
  const reveal =
    gameStatus !== null &&
    progress !== null &&
    typeof progress === 'object' &&
    'deadlineAt' in progress;
  const status: ResolvedRoomBoardStatus = {
    ...gameStatus,
    primaryTally:
      gameStatus === null &&
      message === null &&
      stepDeadlineAt === null &&
      (board.lobbyDetail !== null || personal),
    context: gameStatus?.context ?? board.phaseLabel,
    paper: isAudioPlaying && gameStatus?.paper ? { kind: 'plain' } : gameStatus?.paper,
    message,
    progress: isAudioPlaying && !reveal ? null : progress,
    pendingSeats: isAudioPlaying ? null : (gameStatus?.pendingSeats ?? null),
    icon: gameStatus?.icon ?? (identityBoard ? null : board.icon),
    notices: board.notices,
    tracks: gameStatus?.tracks ?? [],
    footnote: gameStatus?.footnote ?? null,
  };
  const isEmpty =
    status.context === null &&
    (status.message === null || status.message.length === 0) &&
    status.progress === null &&
    status.notices.length === 0 &&
    status.tracks.length === 0 &&
    status.footnote === null;
  return {
    status: isEmpty ? null : status,
    scene,
    stepDeadlineAt: isAudioPlaying ? null : stepDeadlineAt,
    nightProgress: scene?.light === 'night' ? model.progress : null,
  };
}
