/**
 * 把画里有话权威状态投影到共享座位表与房间外壳。
 */

import {
  type DrawbluffCommand,
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffOccupiedSeatCount,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomProfileSelection } from '@/features/room/controllers/useRoomProfileController';
import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { createControlledSeatModel } from '@/features/room/model/createControlledSeatModel';
import { createRoomProfileCardModel } from '@/features/room/model/createRoomProfileCardModel';
import { createRoomSeatConfirmationModel } from '@/features/room/model/createRoomSeatConfirmationModel';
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
import type { RoomHostAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import {
  createAdultWordsSettingRow,
  type RoomGameSetting,
} from '@/features/room/model/RoomGameSetting';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';

import { drawbluffSubmissionBadge } from './drawbluffSubmission';

/** Public lobby settings: drawing rounds and the adult-words switch. */
export function createDrawbluffRoomSummarySettings(
  config: DrawbluffState['config'],
): readonly RoomGameSetting[] {
  return [
    { label: '每人作画轮数', value: `${config.rounds} 轮` },
    createAdultWordsSettingRow(config),
  ];
}

/** 为共享资料卡控件返回公开的席位身份。 */
const getDrawbluffProfileTarget = (state: DrawbluffView, seat: number): RoomProfileTarget | null =>
  getRoomProfileTarget(state.roster, seat);

export interface DrawbluffSeatSourceInput {
  readonly state: DrawbluffView;
  readonly revision: number;
  readonly userId: string;
  readonly controlledSeat: number | null;
}

/** Project Drawbluff seating into the shared room seat-tap contract. */
export const getDrawbluffSeatTapIntent = createRoomSeatTapIntentResolver(getDrawbluffProfileTarget);

export function createDrawbluffSeatDataSource(input: DrawbluffSeatSourceInput): RoomSeatDataSource {
  const { state, revision, userId, controlledSeat } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    roster: state.roster,
    viewerUserId: userId,
    controlledSeat,
    isLobby: state.phase.kind === 'lobby',
    gameName: 'Drawbluff',
    resolveStatusBadge: (seat) =>
      state.match === null ? null : drawbluffSubmissionBadge(state.match, seat),
  });
}

export interface DrawbluffRoomShellModelInput extends Omit<
  RoomShellModelInput,
  | 'gameType'
  | 'phase'
  | 'step'
  | 'isAudioPlaying'
  | 'seatSource'
  | 'seatConfirmation'
  | 'profile'
  | 'playerActions'
  | 'controlledSeat'
> {
  readonly state: DrawbluffView;
  readonly revision: number;
  readonly controlledSeat: number | null;
  readonly seatController: RoomSeatController;
  readonly profileSelection: RoomProfileSelection | null;
  readonly gameDetails: Parameters<typeof createRoomProfileCardModel>[0]['gameDetails'];
  readonly onProfileClose: () => void;
  readonly onProfileLeaveSeat: () => void;
  readonly isLobby: boolean;
  readonly releaseBot: () => void;
  /** 本局复盘入口（平台 useRoomReview）；没有可复盘的对局时为 null。 */
  readonly review: RoomReviewEntry | null;
}

export interface DrawbluffHostManagementInput {
  readonly state: DrawbluffView;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'
  >;
  readonly submit: (
    label: string,
    command: DrawbluffCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
}

function createDrawbluffHostTools(input: DrawbluffHostManagementInput): RoomHostAction[] {
  const { state } = input;
  const actions: RoomHostAction[] = [];
  if (state.phase.kind !== 'lobby' && state.phase.kind !== 'ended')
    actions.push(buildDrawbluffRestartAction(input));
  return actions;
}

function buildDrawbluffRestartAction(input: DrawbluffHostManagementInput): RoomHostAction {
  const { state } = input;
  const wasEnded = state.phase.kind === 'ended';
  return buildResetToLobbyAction({
    // Mid-round a reset aborts the round (red entry); after the round it is the next step.
    category: wasEnded ? 'host' : 'danger',
    // The action declares its confirmation; the surface presenting it (action zone or menu) asks.
    confirmation: {
      title: '重新开始？',
      body: wasEnded
        ? '保留座位和配置，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
        : '保留座位和配置，清除本局并回到准备。本局中止，不结算完成奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
    },
    submit: (actionKey) =>
      input.submit(
        '重新开始',
        { type: 'drawbluff.game.restart', gameSequence: state.gameSequence, wasEnded },
        { actionKey },
      ),
  });
}

/** Assembles the Drawbluff host actions for the current phase: the task stands in the action zone, the rest in the menu. Host gating belongs to the shell factory. */
export function createDrawbluffHostManagement(
  input: DrawbluffHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities } = input;
  const tools = createDrawbluffHostTools(input);
  const roomActions: RoomHostAction[] = [];
  if (capabilities.canConfigureGame.isAllowed)
    roomActions.push(buildRoomConfigAction({ onPress: capabilities.canConfigureGame.execute }));
  if (capabilities.canFillBots.isAllowed)
    roomActions.push(buildFillBotsAction({ submit: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ submit: capabilities.canClearSeats.execute }));
  const occupiedSeatCount = getDrawbluffOccupiedSeatCount(state);
  if (state.phase.kind === 'lobby') {
    const canStart = occupiedSeatCount === state.config.numberOfPlayers;
    const startDisabledReason = canStart
      ? null
      : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
    const submitStart = (actionKey: string) =>
      input.submit('开始游戏', { type: 'drawbluff.game.begin' }, { actionKey });
    const startAction = buildStartGameAction({
      confirmation: { title: HOST_FLOW_CONFIRM.startTitle, body: '将开始本局对局' },
      submit: submitStart,
      isEnabled: canStart,
      disabledReason: startDisabledReason,
    });
    return {
      task: hostActionTask(HOST_ACTION_KEYS.startGame),
      pendingActionKeys: [HOST_ACTION_KEYS.startGame],
      actions: [startAction, ...roomActions, ...tools],
    };
  }
  if (state.phase.kind === 'ended') {
    return {
      // The ended host task is restart, a secondary move; the review is everyone's lookup.
      task: hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]),
      pendingActionKeys: [],
      actions: [buildDrawbluffRestartAction(input), ...tools],
    };
  }
  // 局中房主面板常驻：房间管理区始终在；此刻没有待操作。
  return {
    task: null,
    actions: [...roomActions, ...tools],
  };
}

/** Assembles the Drawbluff RoomShellModel from the hook's projections. */
export function createDrawbluffRoomShellModel(input: DrawbluffRoomShellModelInput): RoomShellModel {
  const { state } = input;
  const seatSource = createDrawbluffSeatDataSource({
    state,
    revision: input.revision,
    userId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'drawbluff',
    isAudioPlaying: false,
    seatSource,
    phase: state.phase.kind,
    step: null,
    seatConfirmation: createRoomSeatConfirmationModel(input.seatController),
    profile: createRoomProfileCardModel({
      selection: input.profileSelection,
      gameDetails: input.gameDetails,
      capabilities: input.capabilities,
      onClose: input.onProfileClose,
      onLeaveSeat: input.onProfileLeaveSeat,
    }),
    playerActions: {
      // 玩家行动必须声明 audience（participant / host / anyone），壳工厂按 viewer 校验。
      message:
        state.phase.kind === 'ended'
          ? buildEndedWaitingMessage({ isEnded: true, viewer: input.viewer })
          : buildLobbyHostStartMessage({ isLobby: input.isLobby, viewer: input.viewer }),
      progress: null,
      // 本局复盘对所有人（房主在内）住查阅栏的复盘位。
      actions: [
        ...(state.phase.kind === 'ended'
          ? [
              buildRequiredReviewButton(input.review, {
                gameType: 'drawbluff',
                phase: state.phase.kind,
              }),
            ]
          : []),
      ],
      group: null,
    },
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.releaseBot,
      gameName: 'Drawbluff',
    }),
  });
}
