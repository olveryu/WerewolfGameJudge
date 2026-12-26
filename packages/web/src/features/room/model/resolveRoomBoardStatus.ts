import type { IoniconName } from '@/components/icons/IonIcon';

import { resolveHostTaskView } from './resolveHostTaskView';
import type { RoomBoardStatusModel, RoomStatusNotice, RoomTrack } from './RoomBoardStatus';
import { resolveRoomKeyState } from './roomKeyState';
import type { RoomShellModel } from './RoomShellModel';

/** Numbered tables and free rosters use the actual host action, including pending commands. */
export function resolveLobbyTitle(model: RoomShellModel, label: string, waitingForSeats: boolean) {
  if (waitingForSeats) return '等待玩家入座';
  const task =
    model.hostManagement &&
    resolveHostTaskView(model.hostManagement, {
      gameType: model.gameType,
      phase: model.phase,
      step: model.step,
    });
  const ready =
    model.viewer.isHost &&
    task?.body.kind === 'moves' &&
    task.body.moves.some(
      (move) =>
        move.standing === 'awaited' &&
        resolveRoomKeyState(model.commands, move.action.press).kind === 'ready',
    );
  return ready ? `可以${label}` : `等待房主${label}`;
}

/** Everything the shell knows about the bar above the seats before it is drawn. */
export interface RoomBoardStatusInput {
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

/**
 * Merges the game's status, the shell's phase/lobby status and the live prompt into the one bar.
 * The game's status wins over the shell's; a prompt (audio narration or seat selection) replaces
 * the message and hides ordinary tallies and pending seats, not the reveal deadline. Notices, tracks and the footnote
 * stay in every case. Returns null when the bar would be empty.
 */
export function resolveRoomBoardStatus(
  board: RoomBoardStatusInput,
  promptMessage: string | null,
  isPromptOverride: boolean,
): ResolvedRoomBoardStatus | null {
  const gameStatus = board.gameStatus;
  const status: ResolvedRoomBoardStatus =
    gameStatus === null
      ? {
          context: board.phaseLabel,
          message: isPromptOverride ? promptMessage : (board.lobbyTitle ?? promptMessage),
          progress: isPromptOverride ? null : board.lobbyDetail,
          pendingSeats: null,
          icon: board.icon,
          notices: board.notices,
          tracks: [],
          footnote: null,
        }
      : {
          context: gameStatus.context ?? board.phaseLabel,
          ...(gameStatus.contextHeading && { contextHeading: gameStatus.contextHeading }),
          paper: isPromptOverride && gameStatus.paper ? { kind: 'plain' } : gameStatus.paper,
          message: isPromptOverride ? promptMessage : gameStatus.message,
          progress:
            isPromptOverride &&
            !(
              gameStatus.progress &&
              typeof gameStatus.progress === 'object' &&
              'deadlineAt' in gameStatus.progress
            )
              ? null
              : gameStatus.progress,
          pendingSeats: isPromptOverride ? null : gameStatus.pendingSeats,
          icon: gameStatus.icon ?? board.icon,
          notices: board.notices,
          tracks: gameStatus.tracks,
          footnote: gameStatus.footnote,
          ...(gameStatus.testId === undefined ? {} : { testId: gameStatus.testId }),
          ...(gameStatus.contextTestId === undefined
            ? {}
            : { contextTestId: gameStatus.contextTestId }),
          ...(gameStatus.footnoteTestId === undefined
            ? {}
            : { footnoteTestId: gameStatus.footnoteTestId }),
        };
  const isEmpty =
    status.context === null &&
    (status.message === null || status.message.length === 0) &&
    status.progress === null &&
    status.notices.length === 0 &&
    status.tracks.length === 0 &&
    status.footnote === null;
  return isEmpty ? null : status;
}
