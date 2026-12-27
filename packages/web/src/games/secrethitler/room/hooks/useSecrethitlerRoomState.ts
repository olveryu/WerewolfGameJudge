/**
 * 组装共享房间控制器；秘密希特勒只负责身份查看与阶段投影。
 */

import {
  getSecrethitlerOccupiedSeatCount,
  isBotSeat,
  type SecrethitlerCommand,
  type SecrethitlerView,
  type SecrethitlerViewModel,
  selectSecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { type ReactNode, useEffect, useState } from 'react';

import type { KeyGroup } from '@/components/keyGroup';
import {
  type RoomBgmControlState,
  useRoomBgmControl,
} from '@/features/room/audio/useRoomBgmControl';
import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import {
  type ReadyRoomSession,
  useReadyRoomSession,
} from '@/features/room/controllers/useReadyRoomSession';
import { type RoleViewing, useRoleViewing } from '@/features/room/controllers/useRoleViewing';
import {
  type RoomAudioResume,
  useRoomAudioResume,
} from '@/features/room/controllers/useRoomAudioResume';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomSetupController } from '@/features/room/controllers/useRoomSetupController';
import { taskSubmit, useRoomTasks, viewingTasks } from '@/features/room/hooks/useRoomTasks';
import { useRoundRecordPanel } from '@/features/room/hooks/useRoundRecordPanel';
import { useSeatPicking } from '@/features/room/hooks/useSeatPicking';
import { useZoneConfirmation } from '@/features/room/hooks/useZoneConfirmation';
import { applyAudioPlaybackLock } from '@/features/room/model/audioPlaybackLock';
import type { RoomStepHeading, RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import {
  createShareRoomCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomInteractionTask, RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { secrethitlerRoomImages } from '@/games/secrethitler/assets/revealArt';
import type { SecrethitlerAudioRuntime } from '@/games/secrethitler/audio/secrethitlerAudioRuntime';
import type { SecrethitlerRoomSession } from '@/games/secrethitler/model/SecrethitlerRoomSession';
import { useWarmImages } from '@/utils/useWarmImages';

import { SECRETHITLER_ACTION_KEYS, secrethitlerActionScope } from '../secrethitlerActionKeys';
import {
  governmentTask,
  SECRETHITLER_POWER_COPY,
  shouldShowMatchSummary,
} from '../secrethitlerPresentation';
import {
  createSecrethitlerHostManagement,
  createSecrethitlerRoomShellModel,
  getSecrethitlerSeatTapIntent,
  hasSecrethitlerSettledRecord,
  SECRETHITLER_HISTORY_KEY,
} from '../secrethitlerRoomAdapter';
import { getSecrethitlerRoomCommandFailureMessage } from '../secrethitlerRoomCommandFailureMessage';
import {
  resolveSecrethitlerBgmLifecycle,
  secrethitlerAudioLog,
  useSecrethitlerAudioOrchestration,
} from './useSecrethitlerAudioOrchestration';
import { useSecrethitlerNightInteraction } from './useSecrethitlerNightInteraction';

const SECRETHITLER_AUDIO_LOCK_EXEMPT_ACTION_KEYS: ReadonlySet<string> = new Set();

/**
 * 秘密希特勒房间 Screen 的显式契约：领域推导（视图模型、身份卡锚点）
 * 全部在本 hook 内组装，Screen 只消费本接口渲染。末尾 return 不许 spread。
 */
export interface SecrethitlerRoomScreenState {
  readonly state: SecrethitlerView;
  readonly shellModel: RoomShellModel;
  /** 当前视角的视图模型（按有效席位裁剪）；大厅为 null。 */
  readonly viewModel: SecrethitlerViewModel | null;
  readonly roomCode: string;
  readonly userId: string;
  readonly mySeat: number | null;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly isHost: boolean;
  readonly bgm: RoomBgmControlState;
  readonly audioResume: RoomAudioResume;
  /** 平台单飞提交：座位动作由调用点显式传 `{ controlledSeat }`，房主命令不传。 */
  readonly submit: ReadyRoomSession<SecrethitlerView, SecrethitlerCommand>['submit'];
  /** The room's key group (`useReadyRoomSession` `commands`). */
  readonly commands: KeyGroup;
  readonly session: SecrethitlerRoomSession;
  /** 本局复盘弹窗、导出舞台与分享进度（平台 useRoomReview），放进房间 gameOverlays。 */
  readonly reviewOverlay: ReactNode;
  /** 身份卡：先落查看记录、确认后再弹卡（平台 useRoleViewing）。 */
  readonly roleViewing: RoleViewing;
  readonly actionModalOpen: boolean;
  readonly isSelecting: boolean;
  /** What the action zone shows beyond its keys: the question in progress, the step's name, the seat hint. */
  readonly zone: {
    readonly interaction: RoomZoneInteraction | null;
    readonly heading: RoomStepHeading | null;
    readonly seatHint: string | null;
  };
  readonly closeAction: () => void;
  /** 公开对局信息（状态条、轨道、对局记录）是否已出现。 */
  readonly showHistory: boolean;
  /** 对局记录面板是否打开（行动区「对局记录」键打开）；公开信息收起时自动关闭。 */
  readonly historyVisible: boolean;
  readonly closeHistory: () => void;
}

/** 把当前就绪 session 绑定到房间壳控制器与命令上。 */
export function useSecrethitlerRoomState(
  props: GameRoomScreenProps<'secrethitler'> & {
    readonly readingInformation?: boolean;
    readonly audio: SecrethitlerAudioRuntime;
    readonly session: SecrethitlerRoomSession;
    readonly review: RoomReviewContribution<SecrethitlerView>;
    readonly entryController: RoomEntryController;
  },
): SecrethitlerRoomScreenState {
  const { session, room, entryController } = props;
  const {
    user,
    state,
    revision,
    submit: dispatch,
    commands,
    submitOperation,
  } = useReadyRoomSession(session, getSecrethitlerRoomCommandFailureMessage);
  useWarmImages(secrethitlerRoomImages(), 'secrethitler room', 'current');
  const isHost = state.hostUserId === user.id;
  useEffect(() => {
    if (isHost) props.audio.preload();
  }, [props.audio, isHost, props.room.roomCode]);
  const mySeat = state.model.mySeat;
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  const isLobby = state.phase.kind === 'lobby';
  // 机器人接管：房主随时可接管；失去房主身份或座位不再是机器人时由共享守卫释放。
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Secrethitler',
  });
  const { controlledSeat, effectiveSeat } = bots;
  const viewModel = isLobby ? null : selectSecrethitlerViewModel(state, controlledSeat);
  const showHistory = viewModel !== null && shouldShowMatchSummary(state);
  const hasSettledRecord = viewModel !== null && hasSecrethitlerSettledRecord(viewModel);
  const history = useRoundRecordPanel({
    roomCode: room.roomCode,
    scope: { gameType: 'secrethitler', phase: state.phase.kind },
    actionKey: SECRETHITLER_HISTORY_KEY,
    label: '对局记录',
    hasSettledRecord,
  });
  // 房主设备承载电子主持音频，不需要真人朗读或推进。
  const bgm = useRoomBgmControl({
    audio: props.audio,
    isHost,
    lifecycle: resolveSecrethitlerBgmLifecycle(state),
    roomCode: room.roomCode,
    logger: secrethitlerAudioLog,
  });
  const orchestration = useSecrethitlerAudioOrchestration({ session, isHost, audio: props.audio });
  const audioResume = useRoomAudioResume({
    showConfirmation: orchestration.showConfirmation,
    recovery: orchestration.recovery,
    isResumeRequired: orchestration.isResumeRequired,
    resume: orchestration.resumeAfterRejoin,
    onResumed: bgm.startBgmIfEnabled,
  });
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '秘密希特勒',
    isHost,
    entryReason: props.entryReason,
  });
  const {
    seatController,
    profile,
    capabilities: setupCapabilities,
  } = useRoomSetupController({
    session,
    user,
    submitOperation,
    commands,
    isSetup: isLobby,
    isHost,
    mySeat,
    supportsBots: true,
    hasOccupiedSeats: getSecrethitlerOccupiedSeatCount(state) > 0,
    isRoomFull: getSecrethitlerOccupiedSeatCount(state) === state.config.numberOfPlayers,
    configureGame: props.onOpenRoomSettings,
    shareRoom: share.open,
  });
  const audioGate = {
    narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },
  };
  const reading = history.isOpen || props.readingInformation === true || profile.selection !== null;
  const interactionTasks = useRoomTasks(
    {
      roomId: room.roomId,
      roomCode: room.roomCode,
      gameType: state.gameType,
      revision,
      viewer,
      controlledSeat,
      commands,
      connection: entryController.connection,
      ...audioGate,
      reading,
    },
    state.phase.kind === 'viewing'
      ? viewingTasks(
          state.gameSequence,
          effectiveSeat !== null && !state.roleViewedSeats.includes(effectiveSeat),
          'view-identity',
          'secrethitler.role.viewed',
          isHost ? 'secrethitler.game.begin' : null,
          state.roleViewedSeats.length === state.config.numberOfPlayers,
        )
      : [governmentTask(state, viewModel)],
  );
  const submit = taskSubmit(dispatch, interactionTasks);
  const nightInteraction = useSecrethitlerNightInteraction({
    state,
    viewModel,
    userId: user.id,
    roomId: room.roomId,
    effectiveSeat,
    controlledSeat,
    submit,
    ...audioGate,
    isReadingRoomInformation: reading,
    commands,
    connection: entryController.connection,
  });
  const privateActions = useSecrethitlerPrivateActions(
    state,
    submit,
    viewModel,
    controlledSeat,
    interactionTasks.find((task) => task.entry === 'seat'),
  );
  const gameDetails = useGameProfileDetails(profile.selection, '秘密希特勒战绩', '本游戏局数');
  // 本局复盘：入口、弹窗与图片分享归平台，复盘文档由模块声明的 review 给出。
  const review = useRoomReview({
    contribution: props.review,
    state,
    viewer,
    roomId: room.roomId,
    roomCode: room.roomCode,
  });
  const capabilities: RoomCapabilities = {
    ...setupCapabilities,
    canShareRoom: createShareRoomCapability(isLobby || state.phase.kind === 'viewing', share.open),
    canTakeOverBots: bots.capability,
  };
  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    inGameAction: privateActions.handleSeatTap,
    state,
    currentSeat: mySeat,
    resolveIntent: getSecrethitlerSeatTapIntent,
    profile,
    seatController,
  });
  const buildHostManagement = () =>
    applyAudioPlaybackLock(
      createSecrethitlerHostManagement({
        state,
        capabilities,
        submit,
        onMusicSettings: () => {
          bgm.stopBgm();
          props.onOpenMusicSettings();
        },
      }),
      {
        isAudioPlaying: state.isAudioPlaying,
        exemptActionKeys: SECRETHITLER_AUDIO_LOCK_EXEMPT_ACTION_KEYS,
      },
    );

  const shellModel: RoomShellModel = createSecrethitlerRoomShellModel({
    roomCode: room.roomCode,
    commands,
    viewer,
    capabilities,
    onBack: () => entryController.requestExit(capabilities.shouldConfirmExit),
    onTitlePress: titleActions.handleTitlePress,
    user,
    gachaStatus,
    onUserActionPress: props.onOpenUserSettings,
    connection: entryController.connection,
    state,
    revision,
    controlledSeat,
    seatsVisuallyDisabled: false,
    onSeatPress,
    onBotSeatLongPress: bots.capability.isAllowed ? bots.onBotSeatLongPress : null,
    seatController,
    profileSelection: profile.selection,
    gameDetails,
    onProfileClose: profile.close,
    onProfileLeaveSeat: profile.leaveSelf,
    share,
    isLobby,
    buildHostManagement,
    releaseBot: bots.release,
    review: review.entry,
    openIdentity: privateActions.roleViewing.open,
    openAction: privateActions.openAction,
    nightActions: nightInteraction.actions,
    nightMessage: nightInteraction.message,
    isSelecting: privateActions.isSelecting,
    history: { hasSettledRecord, onPress: history.open },
  });
  return {
    state,
    shellModel: { ...shellModel, interactionTasks },
    viewModel,
    zone: {
      interaction: nightInteraction.interaction ?? privateActions.zone.interaction,
      heading: nightInteraction.heading ?? privateActions.zone.heading,
      seatHint: nightInteraction.seatHint ?? privateActions.zone.seatHint,
    },
    roomCode: room.roomCode,
    userId: user.id,
    mySeat,
    effectiveSeat,
    controlledSeat,
    isHost,
    bgm,
    audioResume,
    submit,
    commands,
    session,
    reviewOverlay: review.overlay,
    roleViewing: privateActions.roleViewing,
    actionModalOpen: privateActions.actionModalOpen && !reading,
    isSelecting: privateActions.isSelecting,
    closeAction: privateActions.closeAction,
    showHistory,
    historyVisible: history.isOpen,
    closeHistory: history.close,
  };
}

const TARGET_CONFIRM_LABEL = {
  investigate: '确认调查',
  specialElection: '确认指定',
  execute: '确认处决',
} as const;

const TARGET_SEAT_HINT = {
  investigate: '点座位调查',
  specialElection: '点座位指定下任总统',
  execute: '点座位处决',
} as const;

/** Binds a president's current power and the private answer sheet to the acting seat. */
export function useSecrethitlerPrivateActions(
  state: SecrethitlerView,
  submit: SecrethitlerRoomScreenState['submit'],
  view: SecrethitlerViewModel | null,
  controlledSeat: number | null,
  seatTask: RoomInteractionTask | undefined,
) {
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [dismissedVoteKey, setDismissedVoteKey] = useState<string | null>(null);
  const effectiveSeat = controlledSeat ?? state.model.mySeat;
  const { actionId } = state;
  const currentActionKey = secrethitlerActionScope(state, effectiveSeat);
  if (actionKey !== null && actionKey !== currentActionKey) setActionKey(null);
  const mustResolveHand =
    (state.phase.kind === 'legislativePresident' && effectiveSeat === state.phase.presidentSeat) ||
    (state.phase.kind === 'legislativeChancellor' && effectiveSeat === state.phase.chancellorSeat);
  const phase = state.phase;
  const targetAction =
    phase.kind === 'executive' && phase.power !== 'policyPeek' ? phase.power : null;
  // A targeted power must be used, so the president's seats are pickable as soon as it is theirs.
  const isSelecting = seatTask !== undefined;
  const heading: RoomStepHeading | null =
    !isSelecting || targetAction === null
      ? null
      : {
          title: SECRETHITLER_POWER_COPY[targetAction],
          portrait: null,
          illustration: {
            drawing:
              targetAction === 'investigate'
                ? 'lens'
                : targetAction === 'specialElection'
                  ? 'seal'
                  : 'sword',
          },
        };
  // The question is anchored to the action: a changed action drops it instead of answering late.
  const confirmation = useZoneConfirmation(
    seatTask?.scope ?? currentActionKey,
    seatTask?.isCurrent,
  );
  const eligibleSeats = phase.kind === 'executive' ? phase.eligibleSeats : [];
  const seatPicking = useSeatPicking({
    active: seatTask?.canSelect === true,
    mode: 'trigger',
    eligibleSeats,
    ineligibleTap: 'swallow',
    anchorKey: seatTask?.scope,
    storage: { kind: 'local' },
    onPick: (seat) => {
      if (targetAction === null) return;
      const target = formatSeat(seat);
      const command: SecrethitlerCommand =
        targetAction === 'investigate'
          ? { actionId, type: 'secrethitler.action.investigate', targetSeatId: seat }
          : targetAction === 'specialElection'
            ? { actionId, type: 'secrethitler.action.specialElection', targetSeatId: seat }
            : { actionId, type: 'secrethitler.action.execute', targetSeatId: seat };
      confirmation.ask({
        context: SECRETHITLER_POWER_COPY[targetAction],
        title:
          targetAction === 'investigate'
            ? `调查${target}？`
            : targetAction === 'specialElection'
              ? `指定${target}为下任总统？`
              : `处决${target}？`,
        ...(targetAction === 'execute' ? { body: '处决不可撤销。', tone: 'danger' as const } : {}),
        confirmLabel: TARGET_CONFIRM_LABEL[targetAction],
        actionKey: SECRETHITLER_ACTION_KEYS.presidentPower(targetAction),
        onConfirm: (powerActionKey) =>
          submit('总统行动', command, {
            controlledSeat,
            actionKey: powerActionKey,
            transportFailure: 'toastAndRethrow',
          }),
      });
    },
  });
  const roleViewing = useRoleViewing({
    effectiveSeat,
    identityKey: state.phase.kind === 'lobby' ? null : state.gameSequence,
    hasViewed: state.phase.kind === 'ended' || view?.hasViewedRole === true,
    submitViewed: (actionKey) =>
      submit(
        '查看身份',
        { type: 'secrethitler.role.viewed', gameSequence: state.gameSequence },
        { controlledSeat, actionKey, durable: true },
      ),
  });
  return {
    roleViewing,
    actionModalOpen:
      mustResolveHand ||
      (!isSelecting && actionKey === currentActionKey) ||
      (phase.kind === 'voting' &&
        effectiveSeat !== null &&
        view?.livingSeats.includes(effectiveSeat) === true &&
        view.myVote === null &&
        dismissedVoteKey !== currentActionKey),
    isSelecting,
    zone: {
      interaction:
        confirmation.interaction === null
          ? null
          : { ...confirmation.interaction, illustration: heading?.illustration },
      heading,
      seatHint: isSelecting && targetAction !== null ? TARGET_SEAT_HINT[targetAction] : null,
    },
    handleSeatTap: seatPicking.handleSeatTap,
    openAction: () => setActionKey(currentActionKey),
    closeAction: () => {
      if (phase.kind === 'voting') setDismissedVoteKey(currentActionKey);
      setActionKey((current) => (current === currentActionKey ? null : current));
    },
  };
}
