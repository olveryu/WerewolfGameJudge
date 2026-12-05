/**
 * 把秘密希特勒权威状态投影到共享座位表与房间外壳，不暴露他人身份。
 */

import {
  getSecrethitlerNightParticipants,
  getSecrethitlerOccupiedSeatCount,
  getSecrethitlerUserSeat,
  getSecrethitlerViewingParticipants,
  getSecrethitlerViewModel,
  hasViewedSecrethitlerNightStep,
  isBotSeat,
  type SecrethitlerCommand,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';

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
  allViewedConfirmBody,
  buildAssignRolesAction,
  buildClearSeatsAction,
  buildFillBotsAction,
  buildMarkBotsViewedAction,
  buildMusicSettingsAction,
  buildPendingAwareHostAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  projectViewingProgress,
  seatShortageReason,
  viewedProgressReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
  buildViewIdentityButton,
  resolveViewIdentityAction,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { buildRoundRecordAction } from '@/features/room/model/roundRecordAction';
import {
  buildReviewHostAction,
  buildViewerReviewBottomButtons,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import { getSecrethitlerIdentityName } from '../components/SecrethitlerRoleCardAdapter';
import { getSecrethitlerNightStepLabel, secrethitlerInstruction } from './secrethitlerPresentation';

/** 为共享资料卡控件返回公开的席位身份。 */
/** The phase action, which also leaves the president's seat selection. */
const SECRETHITLER_GAME_ACTION_KEY = 'game-action';

const getSecrethitlerProfileTarget = (
  state: SecrethitlerState,
  seat: number,
): RoomProfileTarget | null => getRoomProfileTarget(state.roster, seat);

export interface SecrethitlerSeatSourceInput {
  readonly state: SecrethitlerState;
  readonly revision: number;
  readonly userId: string;
  readonly controlledSeat: number | null;
}

/** Project Secrethitler seating into the shared room seat-tap contract. */
export const getSecrethitlerSeatTapIntent = createRoomSeatTapIntentResolver(
  getSecrethitlerProfileTarget,
);

export function createSecrethitlerSeatDataSource(
  input: SecrethitlerSeatSourceInput,
): RoomSeatDataSource {
  const { state, revision, userId, controlledSeat } = input;
  const viewerSeat = controlledSeat ?? getSecrethitlerUserSeat(state, userId);
  const view = getSecrethitlerViewModel(state, viewerSeat);
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    roster: state.roster,
    viewerUserId: userId,
    controlledSeat,
    isLobby: state.phase.kind === 'lobby',
    gameName: 'Secrethitler',
    resolveSecondaryLabel: (seat, player) => {
      if (state.hostUserId !== userId || player?.occupant.kind !== 'bot') return null;
      const identity = state.identities[seat];
      return identity === undefined ? null : getSecrethitlerIdentityName(identity);
    },
    // 已查看勾只属于查看阶段（展示契约）：开始即消失。
    resolveShowReadyBadge: (seat) =>
      state.phase.kind === 'viewing' && state.roleViewedSeats.includes(seat),
    resolveHighlight: (seat) =>
      state.phase.kind === 'night' &&
      view.mySeat !== null &&
      !hasViewedSecrethitlerNightStep(state, view.mySeat) &&
      view.knownFascistSeats.includes(seat)
        ? 'danger'
        : undefined,
    resolveIndicators: (seat) => ({
      markers: [
        ...(view.presidentSeat === seat
          ? [{ key: 'president', label: '总统', tone: 'lead' as const }]
          : []),
        ...(view.chancellorSeat === seat
          ? [{ key: 'chancellor', label: '总理', tone: 'info' as const }]
          : []),
      ],
      selection:
        state.phase.kind === 'election' && state.phase.preselectedChancellorSeat === seat
          ? { kind: 'preselected', label: '预选' }
          : null,
      progressLabel:
        state.phase.kind !== 'lobby' && !state.livingSeats.includes(seat) ? '已处决' : null,
    }),
  });
}

export interface SecrethitlerRoomShellModelInput extends Omit<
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
  readonly state: SecrethitlerState;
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
  readonly openIdentity: () => void;
  readonly openAction: () => void;
  readonly nightActions: readonly RoomPlayerAction[];
  readonly nightMessage: string | null;
  readonly isSelecting: boolean;
  readonly isSubmitting: boolean;
  /** 打开对局记录；公开对局信息出现前（大厅、查看身份、首夜播报）为 null。 */
  readonly onOpenHistoryPress: (() => void) | null;
}

export interface SecrethitlerHostManagementInput {
  readonly state: SecrethitlerState;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'
  >;
  readonly isSubmitting: boolean;
  readonly submit: (
    label: string,
    command: SecrethitlerCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
  /** 本局复盘入口；终局时必有。 */
  readonly review: RoomReviewEntry | null;
  readonly onMusicSettings: () => void;
}

/** Assembles the Secrethitler host panel for the current phase. Host gating belongs to the shell factory. */
export function createSecrethitlerHostManagement(
  input: SecrethitlerHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities } = input;
  const hasUnviewedBot = getSecrethitlerViewingParticipants(state).some(
    (participant) => participant.isBot && !state.roleViewedSeats.includes(participant.seat),
  );
  const tools = createSecrethitlerHostTools(input, hasUnviewedBot);
  const roomActions: RoomHostAction[] = [];
  if (capabilities.canConfigureGame.isAllowed)
    roomActions.push(buildRoomConfigAction({ onPress: capabilities.canConfigureGame.execute }));
  if (capabilities.canFillBots.isAllowed)
    roomActions.push(buildFillBotsAction({ onPress: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ onPress: capabilities.canClearSeats.execute }));
  if (state.phase.kind === 'lobby') {
    const occupiedSeatCount = getSecrethitlerOccupiedSeatCount(state);
    const canStart = occupiedSeatCount === state.config.numberOfPlayers;
    const startDisabledReason = canStart
      ? null
      : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
    const submitAssign = () =>
      void input.submit(
        '分配角色',
        { type: 'secrethitler.roles.assign' },
        { actionKey: HOST_ACTION_KEYS.assignRoles },
      );
    const assignAction = buildAssignRolesAction({
      confirmation: {
        title: HOST_FLOW_CONFIRM.assignTitle,
        body: '所有座位已满，将为每位玩家分配身份',
      },
      onPress: submitAssign,
      isEnabled: !input.isSubmitting && canStart,
      disabledReason: startDisabledReason,
      isLoading: input.isSubmitting,
    });
    return {
      task: hostActionTask(HOST_ACTION_KEYS.assignRoles),
      pendingActionKeys: [HOST_ACTION_KEYS.assignRoles],
      actions: [assignAction, ...roomActions, ...tools],
    };
  }
  if (state.phase.kind === 'viewing') {
    // 三段式中段：身份已发、对局未开始。全员查看齐后房主点「开始游戏」
    // 才进入对局（引擎 begin 门同口径，这里先给禁用态与原因）。
    const participants = getSecrethitlerViewingParticipants(state);
    const progress = projectViewingProgress(participants, state.roleViewedSeats);
    const beginGate = createViewingBeginGate({
      ...progress,
      submitting: input.isSubmitting,
      notViewedCopy: viewedProgressReason(progress.viewedCount, progress.totalSeats, '身份'),
    });
    const submitBegin = () =>
      void input.submit(
        '开始游戏',
        { type: 'secrethitler.game.begin' },
        { actionKey: HOST_ACTION_KEYS.startGame },
      );
    const beginAction = buildStartGameAction({
      confirmation: {
        title: HOST_FLOW_CONFIRM.startTitle,
        body: allViewedConfirmBody('身份', '将开始对局'),
      },
      onPress: submitBegin,
      isEnabled: beginGate.isEnabled,
      disabledReason: beginGate.disabledReason,
      isLoading: input.isSubmitting,
    });
    const task = hostActionTask(HOST_ACTION_KEYS.startGame);
    const hostSeat = getSecrethitlerUserSeat(state, state.hostUserId);
    return {
      task,
      pendingActionKeys:
        hostSeat !== null && !state.roleViewedSeats.includes(hostSeat)
          ? []
          : [HOST_ACTION_KEYS.startGame],
      actions: [beginAction, ...roomActions, ...tools],
    };
  }
  if (state.phase.kind === 'ended') {
    if (input.review === null)
      throw new Error('[FAIL-FAST] Secrethitler ended without a review entry');
    return {
      task: { kind: 'choice', primaryKey: HOST_ACTION_KEYS.review, secondaryKeys: ['restart'] },
      pendingActionKeys: input.review.isPending ? [HOST_ACTION_KEYS.review] : [],
      actions: [
        buildReviewHostAction(input.review),
        buildSecrethitlerRestartAction(input),
        ...tools,
      ],
    };
  }
  return {
    task: null,
    pendingActionKeys: [],
    actions: [...roomActions, ...tools],
  };
}

function buildSecrethitlerRestartAction(input: SecrethitlerHostManagementInput): RoomHostAction {
  const { state } = input;
  return buildResetToLobbyAction({
    category: state.phase.kind === 'ended' ? 'host' : 'danger',
    confirmation: {
      title: '重新开始？',
      body:
        state.phase.kind === 'ended'
          ? input.review?.isPending
            ? '你尚未查看本局复盘。重新开始将保留座位和配置、清除本局，之后可能无法查看复盘；本局已结算，奖励不会撤销。'
            : '保留座位和配置，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
          : '保留座位和配置，清除本局并回到准备。本局中止，不结算完成奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
    },
    onPress: async () => {
      await input.submit(
        '重新开始',
        {
          type: 'secrethitler.game.restart',
          gameSequence: state.gameSequence,
          wasEnded: state.phase.kind === 'ended',
        },
        { actionKey: HOST_ACTION_KEYS.restart },
      );
    },
    isEnabled: !input.isSubmitting,
    isLoading: input.isSubmitting,
  });
}

function createSecrethitlerHostTools(
  input: SecrethitlerHostManagementInput,
  hasUnviewedBot: boolean,
): RoomHostAction[] {
  const { state } = input;
  const actions: RoomHostAction[] = [];
  if (state.phase.kind === 'lobby' || state.phase.kind === 'viewing')
    actions.push(buildMusicSettingsAction({ onPress: input.onMusicSettings }));
  if (state.phase.kind !== 'lobby' && state.phase.kind !== 'ended') {
    if (hasUnviewedBot)
      actions.push(
        buildMarkBotsViewedAction({
          viewedNoun: '身份',
          onPress: () => {
            void input.submit(
              '标记机器人已查看',
              {
                type: 'secrethitler.bots.markAllBotsViewed',
              },
              { actionKey: HOST_ACTION_KEYS.markBotsViewed },
            );
          },
          isEnabled: !input.isSubmitting,
          isLoading: input.isSubmitting,
        }),
      );
    const phase = state.phase;
    if (
      phase.kind === 'night' &&
      getSecrethitlerNightParticipants(state).some(
        (seat) => isBotSeat(state.roster, seat) && !hasViewedSecrethitlerNightStep(state, seat),
      )
    )
      actions.push(
        buildPendingAwareHostAction(
          {
            confirmation: { title: '标记机器人已确认？', body: '将为本阶段的机器人确认信息。' },
            key: 'mark-bots-confirmed',
            label: '标记机器人已确认',
            icon: 'checkmark-done-outline',
            category: 'host',
            testID: TESTIDS.roomMarkBotsConfirmedButton,
          },
          input.isSubmitting,
          () => {
            void input.submit(
              '标记机器人已确认',
              {
                type: 'secrethitler.bots.markAllBotsGroupConfirmed',
              },
              { actionKey: 'mark-bots-confirmed' },
            );
          },
        ),
      );
    actions.push(buildSecrethitlerRestartAction(input));
  }
  return actions;
}

/** Assembles the Secrethitler RoomShellModel from the hook's projections. */
export function createSecrethitlerRoomShellModel(
  input: SecrethitlerRoomShellModelInput,
): RoomShellModel {
  const { state } = input;
  const effectiveSeat = input.controlledSeat ?? input.viewer.seat;
  const view = getSecrethitlerViewModel(state, effectiveSeat);
  const instruction = secrethitlerInstruction(state, view);
  const identityAction = resolveViewIdentityAction({
    isVisible:
      effectiveSeat !== null && state.phase.kind !== 'lobby' && state.phase.kind !== 'ended',
    label: '查看身份',
    onPress: input.openIdentity,
  });
  const identityButton =
    identityAction === null
      ? null
      : buildViewIdentityButton(identityAction, {
          key: 'view-identity',
          audience: 'participant',
          testID: TESTIDS.roomViewIdentityButton,
          isSubmitting: input.isSubmitting,
          standing:
            state.phase.kind === 'viewing' &&
            effectiveSeat !== null &&
            !state.roleViewedSeats.includes(effectiveSeat)
              ? 'awaited'
              : 'available',
        });
  const actionButton: RoomPlayerAction | null =
    instruction.action === null || state.phase.kind === 'night' || input.isSelecting
      ? null
      : {
          key: SECRETHITLER_GAME_ACTION_KEY,
          label: instruction.action,
          testID: TESTIDS.secrethitlerGameAction,
          audience: 'participant',
          category: 'player',
          standing: state.phase.kind !== 'voting' || view.myVote === null ? 'awaited' : 'available',
          state: input.isSubmitting
            ? { kind: 'blocked', reason: '正在提交' }
            : { kind: 'ready', onPress: input.openAction },
          ...(state.phase.kind === 'executive' && state.phase.power === 'policyPeek'
            ? { confirmation: { title: '查看政策预览？', confirmLabel: '查看' } }
            : {}),
        };
  const seatSource = createSecrethitlerSeatDataSource({
    state,
    revision: input.revision,
    userId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'secrethitler',
    isAudioPlaying: state.isAudioPlaying,
    seatSource,
    phase: state.phase.kind,
    step: state.phase.kind === 'night' ? (state.phase.steps.current?.stepId ?? null) : null,
    seatConfirmation: createRoomSeatConfirmationModel(input.seatController),
    profile: createRoomProfileCardModel({
      selection: input.profileSelection,
      gameDetails: input.gameDetails,
      capabilities: input.capabilities,
      onClose: input.onProfileClose,
      onLeaveSeat: input.onProfileLeaveSeat,
    }),
    playerActions: {
      // 底部按钮必须声明 audience（participant / host / anyone），壳工厂按 viewer 校验。
      message: input.isSelecting
        ? selectionPrompt(state)
        : state.phase.kind === 'ended'
          ? buildEndedWaitingMessage({ isEnded: true, viewer: input.viewer })
          : state.phase.kind === 'lobby'
            ? buildLobbyHostStartMessage({ isLobby: true, viewer: input.viewer })
            : state.phase.kind === 'night'
              ? (input.nightMessage ?? instruction.message)
              : instruction.message,
      progress:
        state.phase.kind === 'night'
          ? {
              current: 1,
              total: 1,
              label: getSecrethitlerNightStepLabel(),
            }
          : null,
      group: null,
      // 本局复盘对玩家与观战开放（次级档）；房主从任务卡进入。
      actions: [
        ...input.nightActions,
        ...(actionButton === null ? [] : [actionButton]),
        ...(identityButton === null ? [] : [identityButton]),
        ...(input.review === null
          ? []
          : buildViewerReviewBottomButtons(input.review, input.viewer)),
        // 对局记录：局中/终局的对局信息，行动区常驻次键（用户 2026-12-05）；选座时行动区独占。
        ...(input.onOpenHistoryPress === null || input.isSelecting
          ? []
          : [
              buildRoundRecordAction({
                key: 'history',
                label: '对局记录',
                testID: TESTIDS.secrethitlerHistoryButton,
                onPress: input.onOpenHistoryPress,
              }),
            ]),
      ],
    },
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.releaseBot,
      gameName: 'Secrethitler',
    }),
  });
}

const SELECTION_PROMPT = {
  investigate: '请选择要调查的玩家',
  specialElection: '请选择下任总统',
  execute: '请选择要处决的玩家',
} as const;

function selectionPrompt(state: SecrethitlerState): string {
  if (state.phase.kind !== 'executive' || state.phase.power === 'policyPeek') {
    throw new Error('[FAIL-FAST] Seat selection outside a targeted presidential power');
  }
  return SELECTION_PROMPT[state.phase.power];
}
