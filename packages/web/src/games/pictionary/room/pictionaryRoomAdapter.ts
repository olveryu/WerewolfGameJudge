/** Pictionary-owned derivation of game-neutral RoomShell models. */

import {
  getPictionaryOccupiedSeatCount,
  getPictionaryTaskForSeat,
  isPictionaryRoomFull,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { createRoomSeatDataSource } from '@/features/room/model/createRoomSeatDataSource';
import {
  createRoomShellModel,
  type RoomShellModelInput,
} from '@/features/room/model/createRoomShellModel';
import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
import {
  buildClearSeatsAction,
  buildFillBotsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMovesTask,
  seatShortageReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import {
  type RoomCapabilities,
  type RoomProfileTarget,
} from '@/features/room/model/RoomCapabilities';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import { buildLobbyHostStartMessage } from '@/features/room/model/RoomPlayerActions';
import type {
  RoomSeatDataSource,
  RoomSeatViewModel,
} from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { submissionStatusBadge } from '@/features/room/model/RoomStage';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';

export const PICTIONARY_DISPLAY_NAME = '画画接龙';

interface PictionarySeatSourceInput {
  readonly state: PictionaryState;
  readonly revision: number;
  readonly myUserId: string;
  readonly controlledSeat: number | null;
}

const PICTIONARY_SUBMISSION_LABELS = { done: '已提交', pending: '作答中' } as const;

/**
 * While answering, a seat that marked its task done has handed it in; while settling, a seat
 * has handed in once its entry landed, and a reserved drawing is still uploading.
 */
function getPictionarySeatStatus(
  state: PictionaryState,
  seat: number,
): RoomSeatViewModel['statusBadge'] {
  if (state.phase !== 'answering' && state.phase !== 'settling') return null;
  const task = getPictionaryTaskForSeat(state, seat);
  if (task === null) return null;
  if (state.phase === 'answering') {
    return submissionStatusBadge(PICTIONARY_SUBMISSION_LABELS, state.readySeats.includes(seat));
  }
  if (task.chain.entries.length > state.stepIndex)
    return submissionStatusBadge(PICTIONARY_SUBMISSION_LABELS, true);
  if (state.reservations.some((reservation) => reservation.authorSeat === seat)) {
    return { label: '上传中', tone: 'info' };
  }
  return submissionStatusBadge(PICTIONARY_SUBMISSION_LABELS, false);
}

export function createPictionarySeatDataSource(
  input: PictionarySeatSourceInput,
): RoomSeatDataSource {
  const { state } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision: input.revision,
    roster: state.roster,
    viewerUserId: input.myUserId,
    controlledSeat: input.controlledSeat,
    isLobby: state.phase === 'lobby',
    gameName: 'Pictionary',
    resolveStatusBadge: (seat, player) =>
      player === null ? null : getPictionarySeatStatus(state, seat),
  });
}

const getPictionaryProfileTarget = (
  state: PictionaryState,
  seat: number,
): RoomProfileTarget | null => getRoomProfileTarget(state.roster, seat);

export const getPictionarySeatTapIntent = createRoomSeatTapIntentResolver(
  getPictionaryProfileTarget,
);

/** The review entry of a finished round for every viewer, the host included (lookup bar, docs/room-action-zone-design.md A23). */
function createPictionaryReviewButtons(
  state: PictionaryState,
  review: RoomReviewEntry | null,
): readonly RoomPlayerAction[] {
  if (state.phase !== 'ended') return [];
  return [buildRequiredReviewButton(review, { gameType: 'pictionary', phase: state.phase })];
}

function createPictionaryPlayerActions(
  state: PictionaryState,
  viewer: RoomViewer,
  review: RoomReviewEntry | null,
): RoomPlayerActionModel {
  const message = buildLobbyHostStartMessage({ isLobby: state.phase === 'lobby', viewer });
  return {
    message,
    progress: null,
    actions: createPictionaryReviewButtons(state, review),
    group: null,
  };
}

interface PictionaryHostManagementInput {
  readonly state: PictionaryState;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canClearSeats' | 'canFillBots'
  >;
  readonly startRound: (actionKey: string) => Promise<unknown>;
  readonly restartRound: (actionKey: string) => Promise<unknown>;
}

/** Assembles the Pictionary host panel for the current phase. Host gating belongs to the shell factory. */
export function createPictionaryHostManagement(
  input: PictionaryHostManagementInput,
): RoomHostManagementModel {
  const isComplete =
    input.state.phase === 'gallery' ||
    input.state.phase === 'ended' ||
    (input.state.phase === 'transition' && !input.state.revealSettlementPending);
  const restart = buildResetToLobbyAction({
    category: isComplete ? 'host' : 'danger',
    confirmation: {
      title: '重新开始？',
      body: isComplete
        ? '保留座位和配置，清除本局作品并回到准备。本局已结算，请先保存需要保留的内容；之后可能无法查看复盘。'
        : '保留座位和配置，清除本局作品并回到准备。本局中止，不结算完成奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
    },
    submit: input.restartRound,
  });
  if (input.state.phase === 'ended') {
    return {
      // 结束页房主只剩「重新开始」（available，次键）；复盘是所有人查阅栏里的查阅键，不是房主任务（docs/room-action-zone-design.md A23）。
      task: hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]),
      pendingActionKeys: [],
      actions: [restart],
    };
  }
  if (input.state.phase !== 'lobby') {
    return {
      task: null,
      pendingActionKeys: [],
      actions: [restart],
    };
  }
  const startAction: RoomHostAction = buildStartGameAction({
    confirmation: { title: HOST_FLOW_CONFIRM.startTitle, body: '将开始本局绘画接龙' },
    submit: input.startRound,
    isEnabled: isPictionaryRoomFull(input.state),
    disabledReason: seatShortageReason(
      input.state.config.numberOfPlayers,
      getPictionaryOccupiedSeatCount(input.state),
    ),
  });
  const roomActions: RoomHostAction[] = [];
  if (input.capabilities.canConfigureGame.isAllowed) {
    roomActions.push(
      buildRoomConfigAction({
        onPress: input.capabilities.canConfigureGame.execute,
      }),
    );
  }
  if (input.capabilities.canFillBots.isAllowed) {
    roomActions.push(buildFillBotsAction({ submit: input.capabilities.canFillBots.execute }));
  }
  if (input.capabilities.canClearSeats.isAllowed) {
    roomActions.push(buildClearSeatsAction({ submit: input.capabilities.canClearSeats.execute }));
  }
  return {
    task: hostActionTask(HOST_ACTION_KEYS.startGame),
    pendingActionKeys: [HOST_ACTION_KEYS.startGame],
    actions: [startAction, ...roomActions],
  };
}

export interface PictionaryRoomShellModelInput extends Omit<
  RoomShellModelInput,
  'gameType' | 'phase' | 'step' | 'isAudioPlaying' | 'playerActions'
> {
  readonly state: PictionaryState;
  /** The shared review entry; present once the round ended. */
  readonly review: RoomReviewEntry | null;
}

/** Assembles the Pictionary RoomShellModel from the hook's projections. */
export function createPictionaryRoomShellModel(
  input: PictionaryRoomShellModelInput,
): RoomShellModel {
  const { state, review, ...shell } = input;
  return createRoomShellModel({
    ...shell,
    gameType: 'pictionary',
    isAudioPlaying: false,
    phase: state.phase,
    step: null,
    playerActions: createPictionaryPlayerActions(state, input.viewer, review),
  });
}
