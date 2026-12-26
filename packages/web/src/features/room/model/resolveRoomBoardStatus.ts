import type { IoniconName } from '@/components/icons/IonIcon';

import type { ViewingProgress } from './hostManagementActions';
import { resolveHostTaskView } from './resolveHostTaskView';
import type { RoomActionState } from './RoomAction';
import type { RoomBoardStatusModel, RoomStatusNotice, RoomTrack } from './RoomBoardStatus';
import { resolveRoomKeyState } from './roomKeyState';
import { AUDIO_WAITING_LABEL, type RoomPlayerActionModel } from './RoomPlayerActions';
import type { RoomShellModel } from './RoomShellModel';

type LobbyState =
  { readonly kind: 'waitingForSeats' | 'otherHost' | 'noAwaitedMove' } | RoomActionState;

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
  return awaited
    ? resolveRoomKeyState(model.commands, awaited.action.press)
    : { kind: 'noAwaitedMove' };
}

/** Numbered tables and free rosters share the current title mapping. */
export function resolveLobbyTitle(model: RoomShellModel, label: string, waitingForSeats: boolean) {
  const state = resolveLobbyState(model, waitingForSeats);
  if (state.kind === 'waitingForSeats') return '等待玩家入座';
  return state.kind === 'ready' ? `可以${label}` : `等待房主${label}`;
}

export interface RoomIdentityBoard {
  /** Only numbered seats at the viewing checkpoint have a tally. */
  readonly progress: ViewingProgress | null;
}

/** Everything the shell knows about the bar above the seats before it is drawn. */
export interface RoomBoardStatusInput {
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

function firstViewPrompt(model: RoomPlayerActionModel): string | null {
  const awaited = model.actions.find(
    (action) => action.slot?.kind === 'identity' && action.standing === 'awaited',
  );
  return awaited ? `请点击「${awaited.label}」` : null;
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
  const scene = identityBoard ? undefined : board.scene;
  const message = isAudioPlaying
    ? AUDIO_WAITING_LABEL
    : gameStatus !== null
      ? gameStatus.message
      : (board.lobbyTitle ?? model.message ?? (viewing ? firstViewPrompt(model) : null));
  const progress: RoomBoardStatusModel['progress'] =
    gameStatus !== null
      ? gameStatus.progress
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
