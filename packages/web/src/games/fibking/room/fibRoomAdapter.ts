/** FibKing-owned derivation of game-neutral RoomShell models. */

import {
  type FibRole,
  type FibState,
  type FibWordDefinition,
  getFibOccupiedSeatCount,
  getFibRole,
  getFibUserSeat,
  getFibViewingParticipants,
  isFibRoomFull,
} from '@game-judge/game-engine/games/fibking/public';

import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';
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
  buildOwnViewingMessage,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  buildViewingHostWaitMessage,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMessageTask,
  hostMovesTask,
  projectViewingProgress,
  restartConfirmation,
  seatShortageReason,
  viewedProgressReason,
  type ViewingProgress,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import {
  createRoomSetupCapabilities,
  createShareRoomCapability,
  createViewProfilesCapability,
  type RoomCapabilities,
  type RoomCapability,
  type RoomProfileTarget,
} from '@/features/room/model/RoomCapabilities';
import type {
  RoomHostManagementModel,
  RoomHostTask,
} from '@/features/room/model/RoomHostManagement';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import {
  buildPreparationFailureMessage,
  buildSpecialViewMessage,
  buildViewIdentityButton,
  resolveViewIdentityAction,
  VIEW_IDENTITY_LABEL,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

export const FIB_DISPLAY_NAME = '瞎掰王';

const FIB_ROLE_NAMES: Readonly<Record<FibRole, string>> = {
  guesser: '大聪明',
  honest: '老实人',
  fibber: '瞎掰王',
};

/** The word definition's field labels: the identity card and the review. */
export const FIB_DEFINITION_LABELS: Readonly<Record<keyof FibWordDefinition, string>> = {
  coreMeaning: '核心释义',
  usageNote: '使用提示',
};

interface FibCapabilitiesInput {
  readonly state: FibState;
  readonly isHost: boolean;
  readonly mySeat: number | null;
  readonly requestTakeSeat: (seat: number) => void;
  readonly requestMoveSeat: (seat: number) => void;
  readonly leaveSeat: () => void;
  readonly kickSeat: (seat: number) => void;
  readonly clearSeats: (actionKey: string) => Promise<unknown>;
  readonly fillBots: (actionKey: string) => Promise<unknown>;
  readonly configureGame: () => void;
  readonly openProfile: (target: RoomProfileTarget) => void;
  readonly takeOverBots: RoomCapability<readonly [seat: number]>;
  readonly shareRoom: () => void;
}

export function createFibRoomCapabilities(input: FibCapabilitiesInput): RoomCapabilities {
  const isLobby = input.state.phase === 'lobby';
  const occupiedCount = getFibOccupiedSeatCount(input.state);
  const setupCapabilities = createRoomSetupCapabilities({
    isSetup: isLobby,
    isHost: input.isHost,
    supportsBots: true,
    mySeat: input.mySeat,
    hasOccupiedSeats: occupiedCount > 0,
    isRoomFull: isFibRoomFull(input.state),
    requestTakeSeat: input.requestTakeSeat,
    requestMoveSeat: input.requestMoveSeat,
    leaveSeat: input.leaveSeat,
    kickSeat: input.kickSeat,
    clearSeats: input.clearSeats,
    fillBots: input.fillBots,
    configureGame: input.configureGame,
    shareRoom: input.shareRoom,
  });

  return {
    ...setupCapabilities,
    canShareRoom: createShareRoomCapability(
      isLobby ||
        input.state.phase === 'preparing' ||
        input.state.phase === 'preparationFailed' ||
        input.state.phase === 'viewing',
      input.shareRoom,
    ),
    canViewProfiles: createViewProfilesCapability(true, input.openProfile),
    canTakeOverBots: input.takeOverBots,
  };
}

export const getFibProfileTarget = (state: FibState, seat: number): RoomProfileTarget | null =>
  getRoomProfileTarget(state.roster, seat);

/** Project Fib sparse seating into the shared room seat-tap contract. */
export const getFibSeatTapIntent = createRoomSeatTapIntentResolver(getFibProfileTarget);

function getSeatRoleLabel(state: FibState, seat: number): string | null {
  if (
    state.phase === 'lobby' ||
    state.phase === 'preparing' ||
    state.phase === 'preparationFailed'
  ) {
    return null;
  }
  const role = getFibRole(state.round.roles, seat);
  if (state.phase === 'viewing' && role !== 'guesser') {
    return null;
  }
  // Ongoing keeps roles hidden except the guesser's, until the host's
  // guess publicly reveals a seat's real role.
  if (
    state.phase === 'ongoing' &&
    role !== 'guesser' &&
    !state.round.guesses.some((guess) => guess.seat === seat)
  ) {
    return null;
  }
  return FIB_ROLE_NAMES[role];
}

interface FibSeatSourceInput {
  readonly state: FibState;
  readonly revision: number;
  readonly myUserId: string;
  readonly controlledSeat: number | null;
}

export function createFibSeatDataSource(input: FibSeatSourceInput): RoomSeatDataSource {
  const { state } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision: input.revision,
    roster: state.roster,
    viewerUserId: input.myUserId,
    controlledSeat: input.controlledSeat,
    isLobby: state.phase === 'lobby',
    gameName: 'Fib',
    resolveSecondaryLabel: (seat, player) =>
      player === null ? null : getSeatRoleLabel(state, seat),
    // Per-seat viewed badge (public record): the check belongs to the
    // viewing stage only — it clears the moment the round begins.
    resolveShowReadyBadge: (seat) =>
      state.phase === 'viewing' && state.round.viewedSeats.includes(seat),
  });
}

interface FibHostManagementInput {
  readonly state: FibState;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canClearSeats' | 'canFillBots' | 'canShareRoom'
  >;
  readonly startRound: (actionKey: string) => Promise<unknown>;
  readonly markAllBotsViewed: (actionKey: string) => Promise<unknown>;
  readonly beginRound: (actionKey: string) => Promise<unknown>;
  readonly revealRound: (actionKey: string) => Promise<unknown>;
  readonly redrawRound: (actionKey: string) => Promise<unknown>;
  readonly restartGame: (actionKey: string) => Promise<unknown>;
}

function buildFibRestartAction(input: FibHostManagementInput): RoomHostAction {
  return buildResetToLobbyAction({
    category: input.state.phase === 'ended' ? 'host' : 'danger',
    confirmation: restartConfirmation(input.state.phase === 'ended', {
      keep: '座位、配置和已用词记录',
    }),
    submit: input.restartGame,
  });
}

/** What each seat views: the begin gate, its confirmation, the bot mark and the host wait line all name it. */
const FIB_VIEWED_NOUN = '身份';

/**
 * Viewing progress for the begin gate and the host wait line: one
 * definition, so the line can never disagree with the gate.
 */
export function getFibViewingProgress(
  state: Extract<FibState, { phase: 'viewing' }>,
): ViewingProgress {
  return projectViewingProgress(getFibViewingParticipants(state), state.round.viewedSeats);
}

function createFibCurrentFlowActions(input: FibHostManagementInput): RoomHostAction[] {
  switch (input.state.phase) {
    case 'viewing': {
      // Identity scaffold (aligned with werewolf): while bot seats
      // are unmarked, the host can fill their viewed records. The
      // begin gate mirrors the engine checkpoint: play opens only
      // once every seat has viewed, and the panel shows why not.
      const { round } = input.state;
      const participants = getFibViewingParticipants(input.state);
      const progress = getFibViewingProgress(input.state);
      const beginGate = createViewingBeginGate({
        ...progress,
        notViewedCopy: viewedProgressReason(
          progress.viewedCount,
          progress.totalSeats,
          FIB_VIEWED_NOUN,
        ),
      });
      const actions: RoomHostAction[] = [
        buildStartGameAction({
          confirmation: {
            title: HOST_FLOW_CONFIRM.startTitle,
            body: allViewedConfirmBody(FIB_VIEWED_NOUN, '将开始本轮描述'),
          },
          submit: input.beginRound,
          isEnabled: beginGate.isEnabled,
          disabledReason: beginGate.disabledReason,
        }),
      ];
      const hasUnviewedBot = participants.some(
        (participant) => participant.isBot && !round.viewedSeats.includes(participant.seat),
      );
      if (hasUnviewedBot) {
        actions.push(
          buildMarkBotsViewedAction({
            viewedNoun: FIB_VIEWED_NOUN,
            submit: input.markAllBotsViewed,
          }),
        );
      }
      return actions;
    }
    case 'lobby': {
      return [
        buildAssignRolesAction({
          confirmation: {
            title: HOST_FLOW_CONFIRM.assignTitle,
            body: '将为每位玩家分配身份并准备本轮词语',
          },
          submit: input.startRound,
          isEnabled: isFibRoomFull(input.state),
          disabledReason: seatShortageReason(
            input.state.config.numberOfPlayers,
            getFibOccupiedSeatCount(input.state),
          ),
        }),
      ];
    }
    case 'preparing':
      return [];
    case 'preparationFailed':
      return [
        buildCommandHostAction(
          {
            key: 'retry-preparation',
            label: '重新准备',
            icon: 'refresh-outline',
            category: 'host',
            testID: TESTIDS.fibRetryPreparationButton,
          },
          input.startRound,
        ),
        buildFibRestartAction(input),
      ];
    case 'ongoing':
      return [
        buildCommandHostAction(
          {
            key: 'reveal-round',
            label: '公布答案',
            icon: 'eye-outline',
            category: 'host',
            testID: TESTIDS.fibRevealRoundButton,
            confirmation: {
              title: '公布答案？',
              body: '公布后本轮结束，所有玩家都能看到真实释义和身份。',
            },
          },
          input.revealRound,
        ),
        buildCommandHostAction(
          {
            key: 'redraw-round',
            label: '重新抽词',
            icon: 'refresh-outline',
            category: 'host',
            testID: TESTIDS.fibRedrawRoundButton,
            confirmation: {
              title: '重新抽词？',
              body: '当前词语和身份将作废，并重新抽取词语、分配身份。已出现的词语不会再次抽到。',
            },
          },
          input.redrawRound,
        ),
      ];
    case 'ended':
      return [buildFibRestartAction(input)];
  }
}

function createFibRoomManagementActions(input: FibHostManagementInput): RoomHostAction[] {
  const actions: RoomHostAction[] = [];
  if (input.capabilities.canConfigureGame.isAllowed) {
    actions.push(
      buildRoomConfigAction({
        onPress: input.capabilities.canConfigureGame.execute,
      }),
    );
  }
  if (input.capabilities.canFillBots.isAllowed) {
    actions.push(buildFillBotsAction({ submit: input.capabilities.canFillBots.execute }));
  }
  if (input.capabilities.canClearSeats.isAllowed) {
    actions.push(buildClearSeatsAction({ submit: input.capabilities.canClearSeats.execute }));
  }
  return actions;
}

/**
 * The host's declared task per phase (room-shell-contract "Host Task").
 * Keys reference the sheet actions assembled above.
 */
function createFibHostTask(input: FibHostManagementInput): RoomHostTask | null {
  switch (input.state.phase) {
    case 'lobby':
      return hostActionTask(HOST_ACTION_KEYS.assignRoles);
    case 'viewing':
      return hostActionTask(HOST_ACTION_KEYS.startGame);
    case 'preparing':
      return hostMessageTask('正在准备本轮词语', { escapeActionKey: 'restart' });
    case 'preparationFailed':
      // Re-preparation is the recovery path out of a failed state.
      return hostActionTask('retry-preparation');
    case 'ongoing':
      // 大聪明选人：座位直接可点；猜不出时由房主公布答案。
      return hostMessageTask('点座位选择大聪明指认的玩家', { escapeActionKey: 'reveal-round' });
    case 'ended':
      return hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]);
  }
}

function createFibDangerActions(input: FibHostManagementInput): RoomHostAction[] {
  switch (input.state.phase) {
    case 'viewing':
    case 'ongoing':
    case 'preparing':
      return [buildFibRestartAction(input)];
    case 'ended':
    case 'lobby':
    case 'preparationFailed':
      return [];
  }
}

/** Build the complete FibKing Host-only command surface from current room facts. Host gating belongs to the shell factory. */
export function createFibHostManagement(input: FibHostManagementInput): RoomHostManagementModel {
  const actions = [
    ...createFibCurrentFlowActions(input),
    ...createFibRoomManagementActions(input),
    ...createFibDangerActions(input),
  ];

  if (actions.length === 0) {
    throw new Error('FibKing Host management must expose at least one action');
  }
  const { state } = input;
  const hostSeat = getFibUserSeat(state, state.hostUserId);
  const pendingActionKeys =
    state.phase === 'lobby'
      ? [HOST_ACTION_KEYS.assignRoles]
      : state.phase === 'viewing'
        ? hostSeat !== null && !state.round.viewedSeats.includes(hostSeat)
          ? []
          : [HOST_ACTION_KEYS.startGame]
        : [];
  return {
    task: createFibHostTask(input),
    actions,
    pendingActionKeys,
    ...(state.phase === 'preparationFailed' ? { hasPendingDecision: true } : {}),
  };
}

interface FibBottomActionsInput {
  readonly state: FibState;
  readonly isHost: boolean;
  /** The effective seat (own or taken-over bot); null for a spectator. */
  readonly viewerSeat: number | null;
  readonly openIdentity: () => void;
  /** The review （本局复盘） entry; null until the round ended. */
  readonly review: RoomReviewEntry | null;
}

/**
 * The bottom layout: the identity / word view during play, then the
 * public result and the review （本局复盘） for every reader of an ended
 * round.
 */
export function createFibPlayerActions(input: FibBottomActionsInput): RoomPlayerActionModel {
  const primary: RoomPlayerAction[] = [];
  const secondary: RoomPlayerAction[] = [];
  const ghost: RoomPlayerAction[] = [];

  switch (input.state.phase) {
    case 'lobby':
    case 'preparing':
    case 'preparationFailed':
      break;
    case 'viewing':
    case 'ongoing': {
      // 查看动作定义走共享解析：旁观者看题目、在座玩家看身份，同一命令两种内容，
      // 故受众是 anyone.
      const viewIdentityLabel = input.viewerSeat === null ? '查看题目' : VIEW_IDENTITY_LABEL;
      const viewIdentityAction = resolveViewIdentityAction({
        isVisible: true,
        label: viewIdentityLabel,
        onPress: input.openIdentity,
        // 题目对观战者是公开信息，直接打开；在座玩家看的是自己的身份，先问再看。
        asksFirst: input.viewerSeat !== null,
      });
      if (viewIdentityAction !== null) {
        primary.push(
          buildViewIdentityButton(viewIdentityAction, {
            key: 'view-identity',
            audience: 'anyone',
            testID: TESTIDS.roomViewIdentityButton,
            cellLabel: viewIdentityLabel,
            cellDetail: null,
            standing:
              input.state.phase === 'viewing' &&
              input.viewerSeat !== null &&
              !input.state.round.viewedSeats.includes(input.viewerSeat)
                ? 'awaited'
                : 'available',
          }),
        );
      }
      break;
    }
    case 'ended':
      // 结果卡就是终局的身份卡：住查阅栏身份格（用户 2026-12-05 19:46 U4）。在座玩家的结果卡
      // 带着自己的身份，先问再看；观战者看到的是公开结果。
      secondary.push(
        buildViewIdentityButton(
          { label: '查看结果', onPress: input.openIdentity, asksFirst: input.viewerSeat !== null },
          {
            key: 'view-result',
            audience: 'anyone',
            testID: TESTIDS.fibViewResultButton,
            cellLabel: '查看结果',
            cellDetail: null,
            standing: 'available',
          },
        ),
        buildRequiredReviewButton(input.review, { gameType: 'fibking', phase: 'ended' }),
      );
      break;
  }

  return {
    // The host's console carries every phase's host remedy, so the host reads no bottom line,
    // except while the round is being viewed: then the host also waits on every seat.
    message:
      input.isHost && input.state.phase !== 'viewing'
        ? null
        : getPlayerMessage(input.state, input.viewerSeat, input.isHost),
    progress: null,
    actions: [...primary, ...secondary, ...ghost],
    group: null,
  };
}

function getPlayerMessage(
  state: FibState,
  viewerSeat: number | null,
  isHost: boolean,
): string | null {
  switch (state.phase) {
    case 'lobby':
      return viewerSeat === null ? null : '等待房主分配角色';
    case 'preparing':
      return '房主正在准备本轮';
    case 'preparationFailed':
      return buildPreparationFailureMessage({ reason: '词语准备失败', hostAction: '重新准备' });
    case 'viewing': {
      const hasViewed = viewerSeat !== null && state.round.viewedSeats.includes(viewerSeat);
      if (
        viewerSeat !== null &&
        (!isHost || viewerSeat === getFibUserSeat(state, state.hostUserId))
      ) {
        return buildOwnViewingMessage(getFibViewingProgress(state), { isHost, hasViewed });
      }
      if (viewerSeat !== null && !hasViewed) return buildSpecialViewMessage(VIEW_IDENTITY_LABEL);
      if (isHost) {
        return buildViewingHostWaitMessage(getFibViewingProgress(state), FIB_VIEWED_NOUN);
      }
      return viewerSeat === null ? '等待玩家查看身份' : null;
    }
    case 'ongoing':
    case 'ended':
      return null;
  }
}

export function getFibRoleName(role: FibRole): string {
  return FIB_ROLE_NAMES[role];
}

/** 瞎掰王板子信息分组：大聪明 1 + 老实人 1 + 瞎掰王 N−2。 */
export function createFibBoardInfoSections(playerCount: number) {
  return [
    {
      kind: 'role',
      items: [{ roleId: 'guesser', displayName: getFibRoleName('guesser'), count: 1 }],
      tone: 'god',
    },
    {
      kind: 'role',
      items: [{ roleId: 'honest', displayName: getFibRoleName('honest'), count: 1 }],
      tone: 'villager',
    },
    {
      kind: 'role',
      items: [{ roleId: 'fibber', displayName: getFibRoleName('fibber'), count: playerCount - 2 }],
      tone: 'wolf',
    },
  ] as const satisfies readonly BoardInfoSection[];
}

export interface FibRoomShellModelInput extends Omit<
  RoomShellModelInput,
  'gameType' | 'phase' | 'step' | 'isAudioPlaying'
> {
  readonly state: FibState;
}

/** Assembles the FibKing RoomShellModel from the hook's projections. */
export function createFibRoomShellModel(input: FibRoomShellModelInput): RoomShellModel {
  return createRoomShellModel({
    ...input,
    gameType: 'fibking',
    isAudioPlaying: false,
    phase: input.state.phase,
    step: null,
  });
}
