/** Compose shared room controllers with FibKing phase and role semantics. */

import {
  type FibPhase,
  type FibPreparationFailureCode,
  type FibPreparationStage,
  type FibPublicCommand,
  type FibRoundView,
  type FibState,
  getFibOccupiedSeatCount,
  getFibRoundView,
  getFibUserSeat,
  isBotSeat,
} from '@game-judge/game-engine/games/fibking/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { type ReactNode, useMemo, useState } from 'react';

import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import {
  type ReadyRoomSession,
  useReadyRoomSession,
} from '@/features/room/controllers/useReadyRoomSession';
import { type RoleViewing, useRoleViewing } from '@/features/room/controllers/useRoleViewing';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomRosterController } from '@/features/room/controllers/useRoomRosterController';
import {
  type TaskOffer,
  taskSubmit,
  useRoomTasks,
  viewingTasks,
} from '@/features/room/hooks/useRoomTasks';
import { useSeatPicking } from '@/features/room/hooks/useSeatPicking';
import { useZoneConfirmation } from '@/features/room/hooks/useZoneConfirmation';
import { createControlledSeatModel } from '@/features/room/model/createControlledSeatModel';
import { createRoomProfileCardModel } from '@/features/room/model/createRoomProfileCardModel';
import { createRoomSeatConfirmationModel } from '@/features/room/model/createRoomSeatConfirmationModel';
import type { ViewingProgress } from '@/features/room/model/hostManagementActions';
import type { RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import {
  createAdultWordsSettingRow,
  type RoomGameSetting,
} from '@/features/room/model/RoomGameSetting';
import type { RoomInteractionTask, RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import { fibRoomImages } from '@/games/fibking/assets/revealArt';
import type { FibRoomSession } from '@/games/fibking/model/FibRoomSession';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { useWarmImages } from '@/utils/useWarmImages';

import {
  createFibHostManagement,
  createFibPlayerActions,
  createFibRoomCapabilities,
  createFibRoomShellModel,
  createFibSeatDataSource,
  FIB_DISPLAY_NAME,
  getFibProfileTarget,
  getFibSeatTapIntent,
  getFibViewingProgress,
} from '../fibRoomAdapter';
import { getFibRoomCommandFailureMessage } from '../fibRoomCommandFailureMessage';

/** The guesser's pick: the `actionKey` its zone confirmation submits with (commandSubmitKey). */
const FIB_GUESS_ACTION_KEY = 'fibking-guess';

/** Each public guess opens a fresh pick; revealing remains an independent host option. */
export function fibTasks(
  state: FibState,
  effectiveSeat: number | null,
  isHost: boolean,
): TaskOffer[] {
  if (state.phase === 'viewing')
    return viewingTasks(
      state.round.roundId,
      effectiveSeat !== null && !state.round.viewedSeats.includes(effectiveSeat),
      'view-identity',
      'fibking.role.viewed',
      isHost ? 'fibking.game.begin' : null,
      state.round.viewedSeats.length === state.config.numberOfPlayers,
    );
  if (!isHost || state.phase !== 'ongoing') return [];
  const { roundId, guesses } = state.round;
  return [
    {
      decision: roundId,
      step: guesses.length,
      action: 'guess',
      entry: 'seat',
      host: true,
      commands: ['fibking.round.guess'],
    },
    {
      decision: roundId,
      action: 'reveal',
      entry: 'zone',
      host: true,
      keys: ['reveal-round'],
      commands: ['fibking.round.reveal'],
      answered: true,
    },
  ];
}

/** A host pick captures the round and the exact guess window before asking for confirmation. */
export function useFibGuess(
  state: FibState,
  task: RoomInteractionTask | undefined,
  submit: ReadyRoomSession<FibState, FibPublicCommand>['submit'],
) {
  const confirmation = useZoneConfirmation(task?.scope ?? 'no-round', task?.isCurrent);
  const picking = useSeatPicking({
    active: task?.canSelect === true,
    mode: 'trigger',
    eligibleSeats:
      state.phase === 'ongoing'
        ? Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat).filter(
            (seat) =>
              state.roster[seat] != null &&
              !state.round.guesses.some((guess) => guess.seat === seat),
          )
        : [],
    ineligibleTap: 'swallow',
    anchorKey: task?.scope,
    storage: { kind: 'local' },
    onPick: (seat) => {
      if (state.phase !== 'ongoing') throw new Error('[FAIL-FAST] Guess requires ongoing play');
      const { roundId } = state.round;
      const guessIndex = state.round.guesses.length;
      confirmation.ask({
        context: '大聪明选人',
        title: `指认${formatSeat(seat)}为老实人？`,
        body: '选择后将公开该座位的身份。',
        facts: [
          ['选中老实人', '公布答案，直接结束本轮。'],
          ['其他身份', '可以继续指认。'],
        ],
        confirmLabel: '确认指认',
        actionKey: FIB_GUESS_ACTION_KEY,
        onConfirm: (actionKey) =>
          submit(
            '大聪明选人',
            { type: 'fibking.round.guess', roundId, guessIndex, seat },
            { actionKey, transportFailure: 'toastAndRethrow' },
          ),
      });
    },
  });
  return { handleSeatTap: picking.handleSeatTap, interaction: confirmation.interaction };
}

interface UseFibRoomScreenStateParams {
  readonly room: GameRoomScreenProps<'fibking'>['room'];
  readonly entryReason: GameRoomScreenProps<'fibking'>['entryReason'];
  readonly onOpenUserSettings: () => void;
  readonly onOpenRoomSettings: () => void;
  readonly entryController: RoomEntryController;
  readonly readingInformation?: boolean;
  readonly session: FibRoomSession;
  readonly review: RoomReviewContribution<FibState>;
}

export interface FibRoomScreenState {
  readonly shellModel: RoomShellModel;
  readonly roundView: FibRoundView | null;
  /**
   * 在座玩家本轮进行中的身份开牌：首看先确认再落查看记录（平台 useRoleViewing）。
   * 旁观者与结束阶段看的是公开题目 / 结果，不走查看记录，见 isPublicViewOpen。
   */
  readonly roleViewing: RoleViewing;
  /** The effective seat (0-based; a takeover's bot seat); null for a spectator. */
  readonly effectiveSeat: number | null;
  /** 公开视图（观战视角 / 公开结果）打开中；在座玩家离开结束阶段即收起。 */
  readonly isPublicViewOpen: boolean;
  readonly closePublicView: () => void;
  /** 大聪明选人的就地确认；没有待确认的指认时为 null。 */
  readonly zoneInteraction: RoomZoneInteraction | null;
  readonly playerCount: number;
  /** The public settings rows of the summary card and the in-game configuration. */
  readonly settings: readonly RoomGameSetting[];
  readonly occupiedSeatCount: number;
  readonly viewingProgress: ViewingProgress | null;
  readonly phase: FibPhase;
  readonly preparationStage: FibPreparationStage | null;
  readonly preparationFailureCode: FibPreparationFailureCode | null;
  readonly isHost: boolean;
  /** The shared review's dialog, export stage and share progress, for the game overlays. */
  readonly reviewOverlay: ReactNode;
}

export function useFibRoomState({
  readingInformation,
  room,
  entryReason,
  onOpenUserSettings,
  onOpenRoomSettings,
  entryController,
  session,
  review: reviewContribution,
}: UseFibRoomScreenStateParams): FibRoomScreenState {
  const {
    user,
    state,
    revision,
    submit: dispatch,
    commands,
    submitOperation,
  } = useReadyRoomSession(session, getFibRoomCommandFailureMessage);
  useWarmImages(fibRoomImages(), 'fibking room', 'current');
  const isHost = state.hostUserId === user.id;
  const mySeat = getFibUserSeat(state, user.id);
  const viewer = useMemo(
    (): RoomViewer => ({ userId: user.id, isHost, seat: mySeat }),
    [isHost, mySeat, user.id],
  );
  const isLobby = state.phase === 'lobby';
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'FibKing',
  });
  const { controlledSeat, effectiveSeat } = bots;
  // 资料卡全程可开（对齐狼人杀），故用 roster 控制器 + 本家能力表。
  const { seatController, profile, actions } = useRoomRosterController({
    supportsBots: true,
    session,
    user,
    mySeat,
    submitOperation,
    commands,
  });
  const gameDetails = useGameProfileDetails(profile.selection, '瞎掰王战绩', '本游戏轮数');
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: FIB_DISPLAY_NAME,
    isHost,
    entryReason,
  });
  const roundView = useMemo(() => getFibRoundView(state, effectiveSeat), [effectiveSeat, state]);
  const isGuessing = isHost && state.phase === 'ongoing';
  const interactionTasks = useRoomTasks(
    {
      gameType: state.gameType,
      roomId: room.roomId,
      roomCode: room.roomCode,
      revision,
      viewer,
      controlledSeat,
      commands,
      connection: entryController.connection,
      reading: readingInformation || profile.selection !== null,
    },
    fibTasks(state, effectiveSeat, isHost),
  );
  const submit = taskSubmit(dispatch, interactionTasks);

  // ── 身份查看协议 ──
  // 在座玩家：查看阶段首看先发 role.viewed，确认后弹卡；其余阶段直接弹。
  const roleViewing = useRoleViewing({
    effectiveSeat,
    identityKey: state.round === null ? null : state.round.roundId,
    hasViewed:
      state.phase !== 'viewing' ||
      (effectiveSeat !== null && state.round.viewedSeats.includes(effectiveSeat)),
    submitViewed: (actionKey) => {
      if (state.phase !== 'viewing')
        throw new Error('[FAIL-FAST] Role confirmation requires the viewing phase');
      return submit(
        '确认查看身份',
        { type: 'fibking.role.viewed', roundId: state.round.roundId },
        { controlledSeat, actionKey, durable: true },
      );
    },
  });
  // 旁观者与结束阶段：题目 / 公开结果是公开信息，没有查看记录也没有开牌。在座玩家离开结束阶段
  // （房主开新一轮）时公开视图收起：新一轮的身份只经查看协议看。
  const isPublicSurface = effectiveSeat === null || state.phase === 'ended';
  const [isPublicViewRequested, setIsPublicViewRequested] = useState(false);
  const [wasPublicSurface, setWasPublicSurface] = useState(isPublicSurface);
  if (wasPublicSurface !== isPublicSurface) {
    setWasPublicSurface(isPublicSurface);
    if (!isPublicSurface) setIsPublicViewRequested(false);
  }
  const isPublicViewOpen = isPublicViewRequested && isPublicSurface;
  const openIdentity = () => {
    if (isPublicSurface) {
      if (roundView === null) {
        throw new Error('[FAIL-FAST] FibKing public view requires an active or ended round');
      }
      setIsPublicViewRequested(true);
      return;
    }
    roleViewing.open();
  };

  // ── 房主流程 ──
  const startRound = (actionKey: string) => {
    const label =
      state.phase === 'ended'
        ? '再来一局'
        : state.phase === 'preparationFailed'
          ? '重新准备'
          : '分配角色';
    return submit(label, { type: 'fibking.roles.assign' }, { actionKey });
  };
  const beginRound = (actionKey: string) => {
    if (state.phase !== 'viewing') throw new Error('[FAIL-FAST] Begin requires viewing');
    return submit(
      '开始游戏',
      { type: 'fibking.game.begin', roundId: state.round.roundId },
      { actionKey },
    );
  };
  const markAllBotsViewed = (actionKey: string) => {
    return submit('标记机器人已查看', { type: 'fibking.bots.markAllBotsViewed' }, { actionKey });
  };
  const revealRound = (actionKey: string) => {
    if (state.phase !== 'ongoing') throw new Error('[FAIL-FAST] Reveal requires ongoing play');
    return submit(
      '公布答案',
      { type: 'fibking.round.reveal', roundId: state.round.roundId },
      { actionKey },
    );
  };
  const redrawRound = (actionKey: string) => {
    return submit('重新抽词', { type: 'fibking.roles.assign' }, { actionKey });
  };
  const restartGame = (actionKey: string) => {
    if (state.phase === 'lobby') throw new Error('Cannot restart FibKing from the lobby');
    const roundId =
      state.phase === 'preparing'
        ? state.pendingRound.roundId
        : state.phase === 'preparationFailed'
          ? state.preparationFailure.roundId
          : state.round.roundId;
    return submit(
      '重新开始',
      {
        type: 'fibking.game.restart',
        roundId,
        wasEnded: state.phase === 'ended',
      },
      { actionKey },
    );
  };

  // ── 大聪明选人：对局中房主必须做的事，座位直接可点，确认在行动区就地完成 ──
  const guessTask = interactionTasks.find((task) => task.entry === 'seat');
  const guessPicking = useFibGuess(state, guessTask, submit);

  // ── 本局复盘 ──
  const review = useRoomReview({
    contribution: reviewContribution,
    state,
    viewer,
    roomId: room.roomId,
    roomCode: room.roomCode,
  });

  // ── 座位 / 壳 ──
  const capabilities = createFibRoomCapabilities({
    ...actions,
    state,
    isHost,
    mySeat,
    configureGame: onOpenRoomSettings,
    openProfile: profile.open,
    takeOverBots: bots.capability,
    shareRoom: share.open,
  });
  const seatSource = useMemo(
    () => createFibSeatDataSource({ state, revision, myUserId: user.id, controlledSeat }),
    [controlledSeat, revision, state, user.id],
  );
  // 对局中：选人模式下点座即选人；否则只开资料卡。
  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    inGameAction: (seat) => {
      if (isGuessing) return guessPicking.handleSeatTap(seat);
      const target = getFibProfileTarget(state, seat);
      if (target === null) return false;
      profile.open(target);
      return true;
    },
    state,
    currentSeat: mySeat,
    resolveIntent: getFibSeatTapIntent,
    profile,
    seatController,
  });
  const hostManagement = createFibHostManagement({
    state,
    capabilities,
    startRound,
    markAllBotsViewed,
    beginRound,
    revealRound,
    redrawRound,
    restartGame,
  });
  const shellModel: RoomShellModel = createFibRoomShellModel({
    roomCode: room.roomCode,
    commands,
    viewer,
    capabilities,
    onBack: () => entryController.requestExit(capabilities.shouldConfirmExit),
    onTitlePress: titleActions.handleTitlePress,
    user,
    gachaStatus,
    onUserActionPress: onOpenUserSettings,
    connection: entryController.connection,
    state,
    seatSource,
    seatsVisuallyDisabled: false,
    onSeatPress,
    onBotSeatLongPress: bots.capability.isAllowed ? bots.onBotSeatLongPress : null,
    seatConfirmation: createRoomSeatConfirmationModel(seatController),
    profile: createRoomProfileCardModel({
      selection: profile.selection,
      capabilities,
      onClose: profile.close,
      onLeaveSeat: profile.leaveSelf,
      gameDetails,
    }),
    share,
    playerActions: createFibPlayerActions({
      state,
      isHost,
      viewerSeat: effectiveSeat,
      openIdentity,
      review: review.entry,
    }),
    buildHostManagement: () => hostManagement,
    controlledSeat: createControlledSeatModel({
      controlledSeat,
      controlledBotName:
        controlledSeat !== null
          ? (seatSource.getSeat(controlledSeat).player?.displayName ?? null)
          : null,
      release: bots.release,
      gameName: 'FibKing',
    }),
  });

  return {
    shellModel: { ...shellModel, interactionTasks },
    roundView,
    roleViewing,
    effectiveSeat,
    isPublicViewOpen,
    closePublicView: () => setIsPublicViewRequested(false),
    zoneInteraction: guessPicking.interaction,
    playerCount: state.config.numberOfPlayers,
    settings: [createAdultWordsSettingRow(state.config)],
    occupiedSeatCount: getFibOccupiedSeatCount(state),
    viewingProgress: state.phase === 'viewing' ? getFibViewingProgress(state) : null,
    phase: state.phase,
    preparationStage: state.phase === 'preparing' ? state.pendingRound.stage : null,
    preparationFailureCode:
      state.phase === 'preparationFailed' ? state.preparationFailure.failureCode : null,
    isHost,
    reviewOverlay: review.overlay,
  };
}
