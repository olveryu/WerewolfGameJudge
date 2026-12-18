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
  type SecrethitlerViewModel,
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
  buildCommandHostAction,
  buildFillBotsAction,
  buildMarkBotsViewedAction,
  buildMusicSettingsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  buildViewingHostWaitMessage,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMovesTask,
  projectViewingProgress,
  seatShortageReason,
  viewedProgressReason,
  type ViewingProgress,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
  buildViewIdentityButton,
  resolveViewIdentityAction,
  VIEW_IDENTITY_LABEL,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { buildRoundRecordAction } from '@/features/room/model/roundRecordAction';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import { getSecrethitlerIdentityName } from '../components/SecrethitlerRoleCardAdapter';
import { getSecrethitlerNightStepLabel, secrethitlerInstruction } from './secrethitlerPresentation';

/** 为共享资料卡控件返回公开的席位身份。 */
/** The phase action, which also leaves the president's seat selection. */
const SECRETHITLER_GAME_ACTION_KEY = 'game-action';
/** The 对局记录 key: the record cell's action and the panel it opens (`useRoundRecordPanel`). */
export const SECRETHITLER_HISTORY_KEY = 'history';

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
  /** 对局记录：首届政府结算后才有公开记录（`hasSettledRecord`），共享层据此决定出不出现。 */
  readonly history: { readonly hasSettledRecord: boolean; readonly onPress: () => void };
}

/** 首届政府投票结算后，本局才有公开的对局记录。 */
export function hasSecrethitlerSettledRecord(view: SecrethitlerViewModel): boolean {
  return view.history.governments.some((government) => government.outcome !== 'pending');
}

export interface SecrethitlerHostManagementInput {
  readonly state: SecrethitlerState;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'
  >;
  readonly submit: (
    label: string,
    command: SecrethitlerCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
  readonly onMusicSettings: () => void;
}

/** What each seat views: the begin gate, its confirmation, the bot mark and the host wait line all name it. */
const SECRETHITLER_VIEWED_NOUN = '身份';

/**
 * Viewing progress for the begin gate and the host wait line: one
 * definition, so the line can never disagree with the gate.
 */
function getSecrethitlerViewingProgress(state: SecrethitlerState): ViewingProgress {
  return projectViewingProgress(getSecrethitlerViewingParticipants(state), state.roleViewedSeats);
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
    roomActions.push(buildFillBotsAction({ submit: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ submit: capabilities.canClearSeats.execute }));
  if (state.phase.kind === 'lobby') {
    const occupiedSeatCount = getSecrethitlerOccupiedSeatCount(state);
    const canStart = occupiedSeatCount === state.config.numberOfPlayers;
    const startDisabledReason = canStart
      ? null
      : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
    const submitAssign = (actionKey: string) =>
      input.submit('分配角色', { type: 'secrethitler.roles.assign' }, { actionKey });
    const assignAction = buildAssignRolesAction({
      confirmation: {
        title: HOST_FLOW_CONFIRM.assignTitle,
        body: '所有座位已满，将为每位玩家分配身份',
      },
      submit: submitAssign,
      isEnabled: canStart,
      disabledReason: startDisabledReason,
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
    const progress = getSecrethitlerViewingProgress(state);
    const beginGate = createViewingBeginGate({
      ...progress,
      notViewedCopy: viewedProgressReason(
        progress.viewedCount,
        progress.totalSeats,
        SECRETHITLER_VIEWED_NOUN,
      ),
    });
    const submitBegin = (actionKey: string) =>
      input.submit('开始游戏', { type: 'secrethitler.game.begin' }, { actionKey });
    const beginAction = buildStartGameAction({
      confirmation: {
        title: HOST_FLOW_CONFIRM.startTitle,
        body: allViewedConfirmBody(SECRETHITLER_VIEWED_NOUN, '将开始对局'),
      },
      submit: submitBegin,
      isEnabled: beginGate.isEnabled,
      disabledReason: beginGate.disabledReason,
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
    return {
      task: hostMovesTask([{ actionKey: 'restart', standing: 'available' }]),
      pendingActionKeys: [],
      actions: [buildSecrethitlerRestartAction(input), ...tools],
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
          ? '保留座位和配置，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
          : '保留座位和配置，清除本局并回到准备。本局中止，不结算完成奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
    },
    submit: (actionKey) =>
      input.submit(
        '重新开始',
        {
          type: 'secrethitler.game.restart',
          gameSequence: state.gameSequence,
          wasEnded: state.phase.kind === 'ended',
        },
        { actionKey },
      ),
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
          viewedNoun: SECRETHITLER_VIEWED_NOUN,
          submit: (actionKey) =>
            input.submit(
              '标记机器人已查看',
              {
                type: 'secrethitler.bots.markAllBotsViewed',
              },
              { actionKey },
            ),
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
        buildCommandHostAction(
          {
            confirmation: { title: '标记机器人已确认？', body: '将为本阶段的机器人确认信息。' },
            key: 'mark-bots-confirmed',
            label: '标记机器人已确认',
            icon: 'checkmark-done-outline',
            category: 'host',
            testID: TESTIDS.roomMarkBotsConfirmedButton,
          },
          (actionKey) =>
            input.submit(
              '标记机器人已确认',
              {
                type: 'secrethitler.bots.markAllBotsGroupConfirmed',
              },
              { actionKey },
            ),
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
  // 查看阶段房主看过本人身份（或无座位）后等全员，与开始门读同一份查看进度；
  // 全员看齐后让开始键自己说话。房主未看、非房主、观战者仍走 secrethitlerInstruction。
  const isHostWaitingOnViewing =
    state.phase.kind === 'viewing' &&
    input.viewer.isHost &&
    (effectiveSeat === null || state.roleViewedSeats.includes(effectiveSeat));
  const identityAction = resolveViewIdentityAction({
    isVisible:
      effectiveSeat !== null && state.phase.kind !== 'lobby' && state.phase.kind !== 'ended',
    label: VIEW_IDENTITY_LABEL,
    onPress: input.openIdentity,
  });
  const identityButton =
    identityAction === null
      ? null
      : buildViewIdentityButton(identityAction, {
          key: 'view-identity',
          audience: 'participant',
          testID: TESTIDS.roomViewIdentityButton,
          cellLabel: VIEW_IDENTITY_LABEL,
          cellDetail: null,
          standing:
            state.phase.kind === 'viewing' &&
            effectiveSeat !== null &&
            !state.roleViewedSeats.includes(effectiveSeat)
              ? 'awaited'
              : 'available',
        });
  const actionButton: RoomPlayerAction | null =
    instruction.action === null || state.phase.kind === 'night'
      ? null
      : {
          key: SECRETHITLER_GAME_ACTION_KEY,
          label: instruction.action,
          testID: TESTIDS.secrethitlerGameAction,
          audience: 'participant',
          category: 'player',
          standing: state.phase.kind !== 'voting' || view.myVote === null ? 'awaited' : 'available',
          press: { kind: 'open', onPress: input.openAction },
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
      // 总统选人时座位直接可点、确认在行动区就地完成；这里只换状态文字。
      message: input.isSelecting
        ? selectionPrompt(state)
        : state.phase.kind === 'ended'
          ? buildEndedWaitingMessage({ isEnded: true, viewer: input.viewer })
          : state.phase.kind === 'lobby'
            ? buildLobbyHostStartMessage({ isLobby: true, viewer: input.viewer })
            : isHostWaitingOnViewing
              ? buildViewingHostWaitMessage(
                  getSecrethitlerViewingProgress(state),
                  SECRETHITLER_VIEWED_NOUN,
                )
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
      // 全员投完后的结算倒计时紧挨「修改投票」画在操作区；状态栏只留进度。
      settleCountdown:
        state.phase.kind === 'voting' && state.phase.deadlineAt !== null && actionButton !== null
          ? { deadlineAt: state.phase.deadlineAt, kind: '投票', outcome: '揭晓' }
          : null,
      // 本局复盘对所有人（房主在内）住查阅栏。
      actions: [
        ...input.nightActions,
        ...(actionButton === null ? [] : [actionButton]),
        ...(identityButton === null ? [] : [identityButton]),
        ...(state.phase.kind === 'ended'
          ? [
              buildRequiredReviewButton(input.review, {
                gameType: 'secrethitler',
                phase: state.phase.kind,
              }),
            ]
          : []),
        // 对局记录：局中/终局的对局信息，住查阅栏的记录位（用户 2026-12-05）。
        buildRoundRecordAction({
          key: SECRETHITLER_HISTORY_KEY,
          label: '对局记录',
          testID: TESTIDS.secrethitlerHistoryButton,
          hasSettledRecord: input.history.hasSettledRecord,
          onPress: input.history.onPress,
        }),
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
