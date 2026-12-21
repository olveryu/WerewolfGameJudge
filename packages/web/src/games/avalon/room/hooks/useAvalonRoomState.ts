/**
 * 组装共享房间控制器；阿瓦隆只负责阶段、机器人接管与开始游戏。
 */

import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  type AvalonPublicCommand,
  type AvalonRoleId,
  type AvalonState,
  type AvalonViewModel,
  getAvalonOccupiedSeatCount,
  getAvalonUserSeat,
  getAvalonViewModel,
  isBotSeat,
} from '@game-judge/game-engine/games/avalon/public';
import { type Dispatch, type ReactNode, type SetStateAction, useMemo, useState } from 'react';

import type { KeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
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
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import { useRoomActionReadiness } from '@/features/room/hooks/useRoomActionReadiness';
import { useRoundRecordPanel } from '@/features/room/hooks/useRoundRecordPanel';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { isAudioPlaybackLocked } from '@/features/room/model/audioPlaybackLock';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { RoomStepHeading, RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import {
  createShareRoomCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import { AVALON_VOTE_IMAGES } from '@/games/avalon/assets/avalonVoteImages';
import { getBoardRevealArtUrls } from '@/games/avalon/assets/revealArt';
import { getBoardRolePortraits } from '@/games/avalon/assets/roleAvatars';
import { type AvalonRoomSession } from '@/games/avalon/model/AvalonRoomSession';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { useWarmImages } from '@/utils/useWarmImages';

import type { AvalonAudioRuntime } from '../../audio/AvalonAudioPlayer';
import { AVALON_ACTION_KEYS } from '../avalonActionKeys';
import {
  AVALON_HISTORY_KEY,
  createAvalonHostManagement,
  createAvalonRoomShellModel,
  getAvalonSeatTapIntent,
  hasAvalonSettledRecord,
} from '../avalonRoomAdapter';
import { getAvalonRoomCommandFailureMessage } from '../avalonRoomCommandFailureMessage';
import type { AvalonTeamPickKind } from '../components/AvalonTeamPickModal';
import {
  avalonAudioLog,
  resolveAvalonBgmLifecycle,
  useAvalonAudioOrchestration,
} from './useAvalonAudioOrchestration';
import { useAvalonNightInteraction } from './useAvalonNightInteraction';
import { type AvalonSeatPicking, useAvalonSeatPicking } from './useAvalonSeatPicking';

/**
 * 阿瓦隆房间 Screen 的显式契约（P-2b，对齐狼人杀 WerewolfRoomScreenState 形态）：
 * 领域推导全部在本 hook 内组装，Screen 只消费本接口渲染。
 */
export interface AvalonRoomScreenState {
  readonly state: AvalonState;
  readonly shellModel: RoomShellModel;
  /** 当前视角的阶段视图模型；大厅阶段为 null（原在 Screen 内推导，P-2b 下沉）。 */
  readonly viewModel: AvalonViewModel | null;
  readonly roomCode: string;
  readonly userId: string;
  readonly mySeat: number | null;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly isHost: boolean;
  readonly bgm: RoomBgmControlState;
  /** 房主重连后的播报续播门（平台 useRoomAudioResume）。 */
  readonly audioResume: RoomAudioResume;
  readonly submit: ReadyRoomSession<AvalonState, AvalonPublicCommand>['submit'];
  /** 组队选人弹窗开关：null 关闭，preselect / final 为两段 modal。 */
  readonly teamPickModal: AvalonTeamPickKind | null;
  readonly teamPickOpening: number;
  readonly setTeamPickModal: (modal: AvalonTeamPickKind | null) => void;
  /**
   * 组队选人 modal 的确认键（房间提交键）：按当前 modal 段发 preselect / propose（队伍随命令）；
   * 确认即关闭 modal。
   */
  readonly teamPickKey: (kind: AvalonTeamPickKind, seats: readonly number[]) => SubmitKey;
  /** The room's key group (`useReadyRoomSession` `commands`). */
  readonly commands: KeyGroup;
  readonly session: AvalonRoomSession;
  /** 身份卡：先落查看记录、确认后再弹卡（平台 useRoleViewing）。 */
  readonly roleViewing: RoleViewing;
  /** 板子信息里点开的角色预览；与身份卡共用同一弹窗，无揭示动效。 */
  readonly rolePreviewId: AvalonRoleId | null;
  readonly setRolePreviewId: Dispatch<SetStateAction<AvalonRoleId | null>>;
  /** 投票/任务阶段倒计时剩余秒数；不在限时阶段或无截止时为 null。 */
  readonly phaseRemainingSeconds: number | null;
  /** 投票/任务结算逾期：截止已过且宽限期已过，房主可见自救重试（D3 follow-up）。 */
  readonly isOverdue: boolean;
  /** 投票弹窗开关：自动弹一次由 Screen 驱动，底部按钮重开也走这里。 */
  readonly voteModalOpen: boolean;
  readonly setVoteModalOpen: Dispatch<SetStateAction<boolean>>;
  /** 出牌弹窗开关：同投票。 */
  readonly questModalOpen: boolean;
  readonly setQuestModalOpen: Dispatch<SetStateAction<boolean>>;
  /** 提前刺杀选人模式：行动区「刺杀」键开启，座位盘点选由 Screen 的 seatPickHandler 消费，选中后在行动区就地确认。 */
  readonly strikePickMode: boolean;
  /** 对局记录面板是否打开（行动区「对局记录」键打开）；无可记内容时自动关闭。 */
  readonly historyVisible: boolean;
  readonly closeHistory: () => void;
  /** The night step's confirmation or private notice in progress, its heading and seat hint. */
  readonly nightZone: {
    readonly interaction: RoomZoneInteraction | null;
    readonly heading: RoomStepHeading | null;
    readonly seatHint: string | null;
  };
  readonly setStrikePickMode: Dispatch<SetStateAction<boolean>>;
  /** 对局中的座位盘点选（刺杀 / 湖仙）与其待确认目标。 */
  readonly seatPicking: AvalonSeatPicking;
  /** 本局复盘的对话框、导出舞台与分享进度（平台 useRoomReview），Screen 放进 gameOverlays。 */
  readonly reviewOverlay: ReactNode;
}

/** 把当前就绪 session 绑定到房间壳控制器与命令上。 */
export function useAvalonRoomState(
  props: GameRoomScreenProps<'avalon'> & {
    readonly session: AvalonRoomSession;
    /** 模块声明的复盘贡献：房间只渲染这一份复盘。 */
    readonly review: RoomReviewContribution<AvalonState>;
    readonly entryController: RoomEntryController;
    readonly audio: AvalonAudioRuntime;
  },
): AvalonRoomScreenState {
  const { session, room, entryController, audio } = props;
  const { user, state, revision, submit, commands, submitOperation } = useReadyRoomSession(
    session,
    getAvalonRoomCommandFailureMessage,
  );
  useWarmImages(
    [
      ...getBoardRolePortraits(state.config.numberOfPlayers),
      ...getBoardRevealArtUrls(state.config.numberOfPlayers),
      ...AVALON_VOTE_IMAGES,
    ],
    'avalon room',
  );
  const isHost = state.hostUserId === user.id;
  const bgm = useRoomBgmControl({
    audio,
    isHost,
    lifecycle: resolveAvalonBgmLifecycle(state),
    roomCode: room.roomCode,
    logger: avalonAudioLog,
  });
  // 第一晚播报：房主按序播放服务端队列，播完 ack；重连后经续播门重放。
  const orchestration = useAvalonAudioOrchestration({ session, isHost, audio });
  const audioResume = useRoomAudioResume({
    isResumeRequired: orchestration.isResumeRequired,
    resume: orchestration.resumeAfterRejoin,
    onResumed: bgm.startBgmIfEnabled,
  });
  const mySeat = getAvalonUserSeat(state, user.id);
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  // 本局复盘：终局后人人可看可分享；行动区与菜单共用同一入口。
  const review = useRoomReview({
    contribution: props.review,
    state,
    viewer,
    roomId: room.roomId,
    roomCode: room.roomCode,
  });
  const isLobby = state.phase.kind === 'lobby';
  const [rolePreviewId, setRolePreviewId] = useState<AvalonRoleId | null>(null);
  // 阶段弹窗开关（投票 / 出牌 / 湖仙确认）与提前刺杀选人模式：开关住在
  // hook，底部动作区的入口与 Screen 共用同一状态。
  const [voteModalOpen, setVoteModalOpen] = useState(false);
  const [questModalOpen, setQuestModalOpen] = useState(false);
  const [strikePickMode, setStrikePickMode] = useState(false);
  // 机器人接管：房主随时可接管（无阶段条件）；失去房主身份或座位不再是机器人时自动释放。
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Avalon',
  });
  const { controlledSeat, effectiveSeat } = bots;
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '阿瓦隆',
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
    hasOccupiedSeats: getAvalonOccupiedSeatCount(state) > 0,
    isRoomFull: getAvalonOccupiedSeatCount(state) === state.config.numberOfPlayers,
    configureGame: props.onOpenRoomSettings,
    shareRoom: share.open,
  });
  // 身份查看协议：先询问再亮卡，阅读后确认并登记（接管时是被接管座位）。
  const roleViewing = useRoleViewing({
    effectiveSeat,
    identityKey: isLobby ? null : state.gameSequence,
    hasViewed:
      state.phase.kind === 'ended' ||
      (effectiveSeat !== null && state.roleViewedSeats.includes(effectiveSeat)),
    submitViewed: (actionKey) =>
      submit(
        '查看身份',
        { type: 'avalon.role.viewed', gameSequence: state.gameSequence },
        { controlledSeat, actionKey, durable: true },
      ),
  });
  // 组队选人 modal 开关：选人与确认都在 modal 里做（见 confirmTeamPick）。
  const [teamPickModal, setTeamPickModal] = useState<AvalonTeamPickKind | null>(null);
  const actionId = avalonActionId(state);
  const teamStep =
    state.phase.kind !== 'nominate'
      ? null
      : state.phase.preselectedSeats.length === 0
        ? 'preselect'
        : 'final';
  const actionScope = `${actionId}:${effectiveSeat}:${teamStep}`;
  const { openingKey: teamPickOpening, isCurrentPicker } = usePickerLifetime(
    teamStep !== null && teamPickModal === teamStep ? actionScope : null,
  );
  const [previousScope, setPreviousScope] = useState(actionScope);
  // 投票/任务倒计时：只做展示。结算的正确性由服务端定时投递保证（引擎武装倒计时的
  // 同时排下 avalon.settle.due，Worker 到点以系统身份内部结算）；任何手机都不发 expire。
  // isOverdue 是房主自救的共享判定（D3 follow-up）：截止后宽限期已过、结算仍未到达。
  const phaseDeadlineAt =
    state.phase.kind === 'vote' ||
    state.phase.kind === 'quest' ||
    state.phase.kind === 'voteResult' ||
    state.phase.kind === 'questResult'
      ? state.phase.deadlineAt
      : null;
  const { remainingSeconds: phaseRemainingSeconds, isOverdue } = useStageDeadline({
    deadlineAt: phaseDeadlineAt,
  });
  const capabilities: RoomCapabilities = {
    ...setupCapabilities,
    canShareRoom: createShareRoomCapability(isLobby || state.phase.kind === 'viewing', share.open),
    canTakeOverBots: bots.capability,
  };
  const viewModel = useMemo(
    () => (isLobby ? null : getAvalonViewModel(state, effectiveSeat)),
    [effectiveSeat, isLobby, state],
  );
  const seatPicking = useAvalonSeatPicking({ viewModel, strikePickMode, setStrikePickMode });
  // A reconnect may skip directly to another occurrence of the same phase.
  if (previousScope !== actionScope) {
    setPreviousScope(actionScope);
    setTeamPickModal(null);
    setStrikePickMode(false);
    seatPicking.setStrikeConfirm(null);
    seatPicking.setLadyCheckTarget(null);
    setVoteModalOpen(false);
    setQuestModalOpen(false);
  }
  const hasSettledRecord = !isLobby && hasAvalonSettledRecord(state);
  const history = useRoundRecordPanel({
    roomCode: room.roomCode,
    scope: { gameType: 'avalon', phase: state.phase.kind },
    actionKey: AVALON_HISTORY_KEY,
    label: '对局记录',
    hasSettledRecord,
  });
  // 夜间查看：共享步骤机制（键 → 先问 → 内容 → 知道了）。
  const nightInteraction = useAvalonNightInteraction({
    state,
    viewModel,
    userId: user.id,
    roomId: room.roomId,
    effectiveSeat,
    controlledSeat,
    submit,
    narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },
    commands,
    hasPendingDurable: entryController.connection.pendingDurableCount > 0,
  });
  // 对局中的座位点选（湖仙 / 刺杀选人）先于默认座位语义消费点按。
  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    inGameAction: seatPicking.handleSeatTap,
    state,
    currentSeat: mySeat,
    resolveIntent: getAvalonSeatTapIntent,
    profile,
    seatController,
  });
  const buildHostManagement = () =>
    createAvalonHostManagement({
      state,
      capabilities,
      controlledSeat,
      releaseBot: bots.release,
      onMusicSettings: () => {
        bgm.stopBgm();
        props.onOpenMusicSettings();
      },
      submit,
    });

  const selection = profile.selection;
  const gameDetails = useGameProfileDetails(selection, '阿瓦隆战绩', '本游戏局数');
  // 组队选人 modal 确认：队伍随命令发出（preselect / propose），引擎校验尺寸与座位。
  // The picker hands its own kind: it keeps drawing it while it exits after the modal closed.
  const teamPickKey = (kind: AvalonTeamPickKind, seats: readonly number[]): SubmitKey => {
    const label = kind === 'preselect' ? '预选队伍' : '提交队伍';
    return commandSubmitKey(AVALON_ACTION_KEYS.teamPick(kind), label, async (actionKey) => {
      if (!isCurrentPicker() || kind !== teamStep) return;
      setTeamPickModal(null);
      await submit(
        label,
        kind === 'preselect'
          ? { actionId, type: 'avalon.team.preselect', seats }
          : { actionId, type: 'avalon.team.propose', seats },
        { controlledSeat, actionKey },
      );
    });
  };
  const shellModel: RoomShellModel = createAvalonRoomShellModel({
    roomCode: room.roomCode,
    commands,
    viewer,
    capabilities,
    onBack: () => entryController.requestExit(capabilities.shouldConfirmExit),
    onTitlePress: titleActions.handleTitlePress,
    onTitleLongPress: titleActions.handleTitleLongPress,
    user,
    gachaStatus,
    onUserActionPress: props.onOpenUserSettings,
    connection: entryController.connection,
    state,
    revision,
    controlledSeat,
    seatsVisuallyDisabled: isAudioPlaybackLocked(state.isAudioPlaying),
    onSeatPress,
    onBotSeatLongPress: bots.capability.isAllowed ? bots.onBotSeatLongPress : null,
    seatController,
    profileSelection: selection,
    gameDetails,
    onProfileClose: profile.close,
    onProfileLeaveSeat: profile.leaveSelf,
    share,
    isLobby,
    effectiveSeat,
    onViewRolePress: roleViewing.open,
    nightActions: nightInteraction.actions,
    nightMessage: nightInteraction.message,
    settleCountdownSeconds: phaseRemainingSeconds,
    onOpenVotePress: () => setVoteModalOpen(true),
    onOpenQuestPress: () => setQuestModalOpen(true),
    // 两段式组队入口：底部按钮只打开选人 modal，选人与确认都在
    // modal 里做（见 confirmTeamPick）；板子点选已停用。
    onPreselectTeamPress: () => setTeamPickModal('preselect'),
    onProposeTeamPress: () => setTeamPickModal('final'),
    onEarlyStrikePress: () => setStrikePickMode(true),
    review: review.entry,
    strikePickMode,
    history: { hasSettledRecord, onPress: history.open },
    buildHostManagement,
    releaseBot: bots.release,
  });
  useRoomActionReadiness(shellModel, room.roomId, revision, nightInteraction.readiness);
  return {
    state,
    shellModel,
    viewModel,
    nightZone: {
      interaction: nightInteraction.interaction,
      heading: nightInteraction.heading,
      seatHint: nightInteraction.seatHint,
    },
    roomCode: room.roomCode,
    userId: user.id,
    mySeat,
    effectiveSeat,
    controlledSeat,
    isHost,
    bgm,
    audioResume,
    phaseRemainingSeconds,
    isOverdue,
    submit,
    teamPickModal,
    teamPickOpening,
    setTeamPickModal,
    teamPickKey,
    commands,
    session,
    roleViewing,
    rolePreviewId,
    setRolePreviewId,
    voteModalOpen,
    setVoteModalOpen,
    questModalOpen,
    setQuestModalOpen,
    strikePickMode,
    setStrikePickMode,
    seatPicking,
    reviewOverlay: review.overlay,
    historyVisible: history.isOpen,
    closeHistory: history.close,
  };
}
