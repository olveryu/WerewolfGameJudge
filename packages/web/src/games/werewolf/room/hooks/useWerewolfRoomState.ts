/**
 * useWerewolfRoomState — the Werewolf room, composed from the shared room
 * controllers plus the game's own night / day / host hooks.
 *
 * Order of truth: the ready session's `WerewolfView` → the engine's
 * viewer-cropped `WerewolfViewModel` → the night interaction model →
 * the shell model. The screen renders what this hook returns and owns
 * nothing but screen-local toggles (skill preview, strategy sheet).
 */

import {
  type BoardNomination,
  GameStatus,
  getPlayerCount,
  getWerewolfUserSeat,
  readWerewolfView,
  type RoleId,
  sheriffDecisionId,
  type WerewolfDaytimeAnnouncement,
  type WerewolfView,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';
import { getBotDisplayName } from '@game-judge/game-engine/platform/room/getBotDisplayName';
import { isBotOccupant, isBotSeat } from '@game-judge/game-engine/platform/room/seating/roster';
import { type ReactNode, useEffect, useMemo } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import {
  type RoomBgmControlState,
  useRoomBgmControl,
} from '@/features/room/audio/useRoomBgmControl';
import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import { useLastActionToast } from '@/features/room/controllers/useLastActionToast';
import { useReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { type RoleViewing, useRoleViewing } from '@/features/room/controllers/useRoleViewing';
import {
  type RoomAudioResume,
  useRoomAudioResume,
} from '@/features/room/controllers/useRoomAudioResume';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomRosterController } from '@/features/room/controllers/useRoomRosterController';
import { useGatedPanel } from '@/features/room/hooks/useGatedPanel';
import {
  stepOffer,
  type TaskOffer,
  taskSubmit,
  useRoomTasks,
  viewingTasks,
} from '@/features/room/hooks/useRoomTasks';
import { useRoundRecordPanel } from '@/features/room/hooks/useRoundRecordPanel';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { createRoomProfileCardModel } from '@/features/room/model/createRoomProfileCardModel';
import { createRoomSeatConfirmationModel } from '@/features/room/model/createRoomSeatConfirmationModel';
import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import type { StepInteraction } from '@/features/room/steps/useStepInteraction';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { boardImages } from '@/games/werewolf/assets/boardImages';
import type { WerewolfAudioRuntime } from '@/games/werewolf/audio/WerewolfAudioPlayer';
import type {
  WerewolfRoomSession,
  WerewolfSubmit,
} from '@/games/werewolf/model/WerewolfRoomSession';
import { isWerewolfReviewShared } from '@/games/werewolf/review/werewolfReview';
import { log } from '@/utils/logger';
import { useWarmImages } from '@/utils/useWarmImages';

import { buildDawnReport } from '../components/DawnReport';
import { PANEL_FLOW_ACTION_KEYS, resolvePanelFlowCurrentStep } from '../day/panelFlow';
import {
  hasSheriffSettledRecord,
  SHERIFF_DETAILS_KEY,
  SHERIFF_OPEN_VOTE_KEY,
} from '../day/sheriffElectionPlayerActions';
import { type SheriffElectionPanelModel, useSheriffElection } from '../day/useSheriffElection';
import { WEREWOLF_ACTION_KEYS } from '../werewolfActionKeys';
import { buildWerewolfGuideMessage } from '../werewolfGuideMessage';
import {
  createWerewolfPlayerActions,
  createWerewolfRoomCapabilities,
  createWerewolfRoomShellModel,
  createWerewolfStepActionList,
  deriveWerewolfSeatCounts,
  isWerewolfSetup,
  WEREWOLF_DISPLAY_NAME,
} from '../werewolfRoomAdapter';
import { getWerewolfRoomCommandFailureMessage } from '../werewolfRoomCommandFailureMessage';
import { useRoomModals } from './useRoomModals';
import {
  resolveWerewolfBgmLifecycle,
  useWerewolfAudioOrchestration,
  werewolfRuntimeLog,
} from './useWerewolfAudioOrchestration';
import { type MvpSelection, useWerewolfHostFlow } from './useWerewolfHostFlow';
import { useWerewolfNightInteraction } from './useWerewolfNightInteraction';

const sheriffVoteLog = log.extend('SheriffVote');

function handoffTasks(state: WerewolfView, isHost: boolean): TaskOffer[] {
  if (!isHost || (state.status !== GameStatus.Day && state.status !== GameStatus.Ended)) return [];
  const next = resolvePanelFlowCurrentStep({
    roomStatus: state.status,
    progress: { lastNightInfoConfirmed: state.lastNightInfoConfirmed === true },
    reviewShared: isWerewolfReviewShared(state),
  });
  const tasks: TaskOffer[] = [];
  if (next === 'lastNightInfo')
    tasks.push({
      decision: state.gameSequence,
      action: 'lastNightInfo',
      entry: 'zone',
      host: true,
      keys: [PANEL_FLOW_ACTION_KEYS.lastNightInfo],
      commands: ['werewolf.lastNightInfo.confirm'],
    });
  tasks.push({
    decision: state.gameSequence,
    action: 'grantReview',
    entry: 'zone',
    host: true,
    keys: [PANEL_FLOW_ACTION_KEYS.grantReview],
    commands: ['werewolf.review.share'],
    answered: next !== 'grantReview',
  });
  return tasks;
}

function electionTasks(
  panel: SheriffElectionPanelModel | null,
  decision: string,
  isHost: boolean,
): TaskOffer[] {
  if (!panel) return [];
  const { view } = panel;
  const tasks: TaskOffer[] = [];
  const add = (action: string, key: string, host: boolean, answered: boolean) =>
    tasks.push({
      decision,
      action,
      host,
      answered,
      entry: 'zone',
      keys: [key],
      commands: [`werewolf.sheriff.${action}`],
    });
  if (view.canVote)
    add('vote', SHERIFF_OPEN_VOTE_KEY, false, view.myBallot?.kind !== 'notSubmitted');
  if (view.canRegister) add('register', 'sheriff-register', false, true);
  if (view.canCancelRegistration)
    add('cancelRegistration', 'sheriff-cancel-registration', false, true);
  if (view.canWithdraw) add('withdraw', 'sheriff-withdraw', false, true);
  if (view.canAdvance) add('advance', 'sheriff-advance', true, false);
  if (isHost && ['candidateSpeech', 'firstVote', 'runoffSpeech', 'runoffVote'].includes(view.phase))
    add('endBySelfDestruct', 'sheriff-self-destruct', true, true);
  return tasks;
}

/** Passive toasts for non-hosts, keyed by the host command that produced the revision. */
const LAST_ACTION_TOASTS = {
  'werewolf.roles.assign': {
    level: 'info',
    text: '角色已分配，点击下方「查看身份」查看你的身份',
  },
  'werewolf.game.begin': { level: 'info', text: '夜幕降临，请等待指示' },
  'werewolf.game.restart': { level: 'info', text: '房主已重新开始游戏' },
} as const;

interface WerewolfRoleCard {
  readonly viewing: RoleViewing;
  /** The effective seat's role; null before the deal or for spectators. */
  readonly roleId: RoleId | null;
  /** The seat whose card is viewed (own or controlled bot seat); null while unseated. */
  readonly seat: number | null;
}

/** The shared review's overlay plus the host's seat-grant picker. */
interface WerewolfReviewAccess {
  readonly overlay: ReactNode;
  readonly isGrantVisible: boolean;
  readonly grantSeats: readonly { readonly seat: number; readonly displayName: string }[];
  readonly closeGrant: () => void;
  /** The grant picker's confirm key for the picked seats (a room submit key). */
  readonly grantKey: (allowedSeats: readonly number[]) => SubmitKey;
}

/** The board suggestion keys: room submit keys (`commandSubmitKey`). */
interface WerewolfBoardNominations {
  readonly upvoteKey: (targetUserId: string) => SubmitKey;
  readonly withdrawKey: SubmitKey;
  /**
   * Adopts `nomination`'s board (clearing seats first when the player count changes), then runs
   * `onAdopted`.
   */
  readonly adoptKey: (nomination: BoardNomination, onAdopted: () => void) => SubmitKey;
}

export interface WerewolfRoomScreenState {
  readonly state: WerewolfView;
  readonly viewModel: WerewolfViewModel;
  readonly shellModel: RoomShellModel;
  readonly roomCode: string;
  readonly roomId: string;
  readonly userId: string;
  readonly isHost: boolean;
  /** Armed night-step / sheriff-vote countdown remaining seconds; null without a deadline. */
  readonly remainingSeconds: number | null;
  readonly voteDeadlineAt: number | null;
  /** The armed settle is overdue: deadline passed and the grace elapsed. */
  readonly isOverdue: boolean;
  readonly submit: WerewolfSubmit;
  readonly bgm: RoomBgmControlState;
  readonly roleCard: WerewolfRoleCard;
  readonly audioResume: RoomAudioResume;
  readonly night: StepInteraction;
  readonly nightStatusLine: ReturnType<typeof useWerewolfNightInteraction>['completion'];
  readonly sheriffElectionPanel: SheriffElectionPanelModel | null;
  readonly isSheriffDetailsVisible: boolean;
  readonly closeSheriffDetails: () => void;
  /** The ballot dialog (选择投票 / 修改投票): open only while the viewer may vote. */
  readonly isSheriffVoteVisible: boolean;
  readonly closeSheriffVote: () => void;
  readonly mvpSelection: MvpSelection | null;
  readonly closeMvpSelection: () => void;
  /** The host's 「重新推进」 key for an overdue stage settle. */
  readonly retrySettleKey: SubmitKey;
  readonly reviewAccess: WerewolfReviewAccess;
  readonly lastNightLookup: {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly announcements: readonly WerewolfDaytimeAnnouncement[];
    readonly showDeaths: () => void;
    readonly showAnnouncement: (announcement: WerewolfDaytimeAnnouncement) => void;
  };
  readonly boardNominations: WerewolfBoardNominations;
}

const resolveWerewolfSeatTapIntent = createRoomSeatTapIntentResolver<WerewolfView>((state, seat) =>
  getRoomProfileTarget(state.roster, seat),
);

function buildLastNightInfo(state: WerewolfView) {
  const deaths = state.lastNightDeaths ?? [];
  const announcements = state.display.announcements
    .filter((announcement) => announcement.timing === 'beforeSheriff')
    .map((announcement) => announcement.message);
  return {
    summary: '',
    detail: buildDawnReport(state, deaths),
    facts: [...announcements.map((message, index) => [`公告 ${index + 1}`, message] as const)],
  };
}

export function useWerewolfRoomState(
  props: GameRoomScreenProps<'werewolf'> & {
    readonly session: WerewolfRoomSession;
    readonly review: RoomReviewContribution<WerewolfView>;
    readonly entryController: RoomEntryController;
    readonly audio: WerewolfAudioRuntime;
  },
  isReadingRoomInformation: boolean,
): WerewolfRoomScreenState {
  const { session, room, entryController, audio } = props;
  const roomCode = room.roomCode;
  const ready = useReadyRoomSession(session, getWerewolfRoomCommandFailureMessage);
  const { user, state, revision } = ready;
  useWarmImages(boardImages(state.templateRoles), 'werewolf room', 'current');
  const isHost = state.hostUserId === user.id;
  useEffect(() => {
    if (isHost) audio.preload(state.templateRoles);
  }, [audio, isHost, room.roomCode, state.templateRoles]);
  const mySeat = getWerewolfUserSeat(state, user.id);
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  const status = state.status;

  // ── Bots, viewer, projection ──
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Werewolf',
  });
  const { controlledSeat, effectiveSeat } = bots;
  const viewModel = useMemo(
    () => readWerewolfView(state, { seat: effectiveSeat, isHost }),
    [effectiveSeat, isHost, state],
  );

  // ── Audio: narration orchestration, host resume gate, BGM ──
  const bgm = useRoomBgmControl({
    audio,
    isHost,
    lifecycle: resolveWerewolfBgmLifecycle(state),
    roomCode,
    logger: werewolfRuntimeLog,
  });
  const orchestration = useWerewolfAudioOrchestration({ session, isHost, audio });
  const audioResume = useRoomAudioResume({
    showConfirmation: orchestration.showConfirmation,
    recovery: orchestration.recovery,
    isResumeRequired: orchestration.isResumeRequired,
    resume: orchestration.resumeAfterRejoin,
    onResumed: bgm.startBgmIfEnabled,
  });

  useLastActionToast({
    lastCommand: ready.lastCommand,
    isHost,
    mySeat,
    messages: LAST_ACTION_TOASTS,
  });

  // ── Shared room controllers ──
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode,
    gameDisplayName: WEREWOLF_DISPLAY_NAME,
    isHost,
    entryReason: props.entryReason,
  });
  const { seatController, profile, actions } = useRoomRosterController({
    supportsBots: true,
    session,
    user,
    mySeat,
    submitOperation: ready.submitOperation,
    commands: ready.commands,
  });
  const gameDetails = useGameProfileDetails(profile.selection, '狼人杀战绩', '本游戏局数');
  const capabilities = createWerewolfRoomCapabilities({
    status,
    isHost,
    mySeat,
    hasOccupiedSeats: Object.values(state.roster).some((occupant) => occupant != null),
    ...actions,
    configureGame: props.onOpenRoomSettings,
    takeOverBots: bots.capability,
    shareRoom: share.open,
  });

  // ── Deadline: the armed night step / sheriff vote. Countdown only:
  // the server settles the deadline (werewolf.settle.due); no client
  // sends expiry. isOverdue is the host self-rescue's shared decision:
  // deadline passed and the grace elapsed.
  const { deadlineAt } = state.display;
  const { remainingSeconds, isOverdue } = useStageDeadline({
    deadlineAt,
  });

  const decisionId = state.sheriffElection
    ? sheriffDecisionId(state)
    : `${state.gameSequence}:${viewModel.step?.serial ?? 0}`;
  const sheriffElectionPanel = useSheriffElection({
    gameState: state,
    effectiveSeat,
    isHost,
    deadlineAt,
    submit: (label, command, options) => submit(label, command, { ...options, controlledSeat }),
  });
  const sheriffDetails = useRoundRecordPanel({
    roomCode: room.roomCode,
    scope: { gameType: 'werewolf', phase: status },
    actionKey: SHERIFF_DETAILS_KEY,
    label: '警长详情',
    hasSettledRecord:
      sheriffElectionPanel !== null && hasSheriffSettledRecord(sheriffElectionPanel),
  });
  const reading = isReadingRoomInformation || sheriffDetails.isOpen || profile.selection !== null;
  const voted =
    effectiveSeat !== null && viewModel.stepSeatStatuses[effectiveSeat]?.kind === 'vote';
  const interactionTasks = useRoomTasks(
    {
      roomId: room.roomId,
      roomCode,
      gameType: state.gameType,
      revision,
      viewer,
      controlledSeat,
      commands: ready.commands,
      connection: entryController.connection,
      reading,
      narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },
    },
    status === GameStatus.Assigned || status === GameStatus.Ready
      ? viewingTasks(
          state.gameSequence,
          effectiveSeat !== null && !viewModel.viewedSeats.includes(effectiveSeat),
          'viewRole',
          'werewolf.role.viewed',
          isHost && !state.rules?.isPlagueMode ? 'werewolf.game.begin' : null,
          status === GameStatus.Ready,
        )
      : [
          stepOffer(state.gameSequence, viewModel.step, 'werewolf.step.submit', voted),
          ...electionTasks(sheriffElectionPanel, decisionId, isHost),
          ...handoffTasks(state, isHost),
        ],
  );
  const submit = taskSubmit(ready.submit, interactionTasks);
  // ── Night ──
  const nightState = useWerewolfNightInteraction({
    state,
    viewModel,
    userId: user.id,
    roomId: room.roomId,
    effectiveSeat,
    controlledSeat,
    submit,
    narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },
    isReadingRoomInformation: reading,
    commands: ready.commands,
    connection: entryController.connection,
  });
  const night = nightState.interaction;

  // ── Identity viewing ──
  const myRole = viewModel.myRole;
  const roleViewing = useRoleViewing({
    effectiveSeat,
    identityKey: myRole === null ? null : state.gameSequence,
    hasViewed: effectiveSeat !== null && viewModel.viewedSeats.includes(effectiveSeat),
    submitViewed: (actionKey) =>
      submit(
        '查看身份',
        { type: 'werewolf.role.viewed', gameSequence: state.gameSequence },
        { controlledSeat, actionKey, durable: true },
      ),
  });

  // ── Day: sheriff election ──
  const canSheriffVote = sheriffElectionPanel?.view.canVote === true;
  // The ballot closes with the vote (a reveal, a runoff's start); a later vote opens it afresh.
  const sheriffVote = useGatedPanel({
    isGateOpen: canSheriffVote,
    decisionId: JSON.stringify([room.roomId, decisionId, user.id, effectiveSeat]),
    scope: { gameType: 'werewolf', phase: status },
    actionKey: SHERIFF_OPEN_VOTE_KEY,
    onClosedByGate: () =>
      sheriffVoteLog.info('sheriff vote dialog closed: the vote is over for this viewer', {
        roomCode,
        phase: sheriffElectionPanel?.view.phase ?? null,
      }),
  });

  // ── Review: the shared 本局复盘, plus the host's seat grants ──
  const panelFlow = { lastNightInfoConfirmed: state.lastNightInfoConfirmed === true };
  const announcements =
    isHost && (status === GameStatus.Day || status === GameStatus.Ended)
      ? state.display.announcements.filter(
          (announcement) => announcement.timing !== 'beforeSheriff',
        )
      : [];
  const review = useRoomReview({
    contribution: props.review,
    state,
    viewer,
    roomId: room.roomId,
    roomCode,
  });
  const modals = useRoomModals({
    gameSequence: state.gameSequence,
    getLastNightInfo: () => buildLastNightInfo(state),
    grantReviewAccess: (allowedSeats, actionKey) =>
      submit(
        '授权查看复盘',
        { type: 'werewolf.review.share', gameSequence: state.gameSequence, allowedSeats },
        { actionKey },
      ),
  });

  // ── Host flow ──
  const hostFlow = useWerewolfHostFlow({
    state,
    submit,
    audio,
  });

  // ── Board nominations (lobby) ──
  const boardNominations: WerewolfBoardNominations = {
    upvoteKey: (targetUserId) =>
      commandSubmitKey(WEREWOLF_ACTION_KEYS.boardUpvote(targetUserId), '投票板子', (actionKey) =>
        submit('投票板子', { type: 'werewolf.board.upvote', targetUserId }, { actionKey }),
      ),
    withdrawKey: commandSubmitKey(WEREWOLF_ACTION_KEYS.boardWithdraw, '撤回建议', (actionKey) =>
      submit('撤回建议', { type: 'werewolf.board.withdraw' }, { actionKey }),
    ),
    adoptKey: (nomination, onAdopted) => {
      const roles = nomination.roles;
      return commandSubmitKey(
        WEREWOLF_ACTION_KEYS.boardAdopt(nomination.userId),
        '采纳板子',
        async (actionKey) => {
          if (getPlayerCount(roles) !== getPlayerCount(state.templateRoles)) {
            const cleared = await submit('清空座位', { type: 'room.seat.clear' }, { actionKey });
            if (!cleared) return;
          }
          await submit(
            '采纳板子',
            { type: 'werewolf.config.update', templateRoles: roles },
            { actionKey },
          );
          onAdopted();
        },
      );
    },
  };

  // ── Seat taps ──
  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isWerewolfSetup(status),
    inGameAction: (seat) => {
      if (status === GameStatus.Ongoing) return night.onSeatTap(seat);
      if (status === GameStatus.Day) return true;
      const target = getRoomProfileTarget(state.roster, seat);
      if (target === null) return false;
      profile.open(target);
      return true;
    },
    state,
    currentSeat: mySeat,
    resolveIntent: resolveWerewolfSeatTapIntent,
    profile,
    seatController,
  });

  // ── Bottom actions, guide, shell ──
  const playerActionList = createWerewolfStepActionList({
    viewModel,
    step: night,
    isHost,
    effectiveSeat,
    isAudioPlaying: state.isAudioPlaying,
    review: review.entry,
    onViewRole: roleViewing.open,
    onPersonalView: modals.showPersonalView,
  });
  const playerActions = createWerewolfPlayerActions({
    state,
    viewModel,
    isHost,
    isAudioPlaying: state.isAudioPlaying,
    actions: playerActionList,
    actionMessage: nightState.actionMessage,
    nightStatusLine: nightState.nightStatusLine,
    isStepActor: nightState.isStepActor,
    guideMessage: buildWerewolfGuideMessage({
      isHost,
      roomStatus: status,
      effectiveSeat,
      controlledSeat,
      isPlagueMode: state.rules?.isPlagueMode,
      viewModel,
      viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
    }),
    sheriffElectionPanel,
    openSheriffDetails: sheriffDetails.open,
    openSheriffVote: sheriffVote.open,
  });

  const shellModel = createWerewolfRoomShellModel({
    commands: ready.commands,
    state,
    viewModel,
    seatSelection: night.seatSelection,
    revision,
    roomCode,
    viewer,
    capabilities,
    connection: entryController.connection,
    onBack: () => entryController.requestExit(capabilities.shouldConfirmExit),
    onTitlePress: titleActions.handleTitlePress,
    user,
    gachaStatus,
    onUserActionPress: props.onOpenUserSettings,
    seatConfirmation: createRoomSeatConfirmationModel(seatController),
    profile: createRoomProfileCardModel({
      selection: profile.selection,
      capabilities,
      onClose: profile.close,
      onLeaveSeat: profile.leaveSelf,
      gameDetails,
    }),
    share,
    onSeatPress,
    controlledSeat,
    onReleaseBot: bots.release,
    playerActions,
    sheriffElectionPanel,
    panelFlow,
    onHostControl: hostFlow.onHostControl,
    hostControlConfirmations: hostFlow.hostControlConfirmations,
    onMarkAllBotsViewed: hostFlow.markAllBotsViewed,
    onMarkAllBotsGroupConfirmed: hostFlow.markAllBotsGroupConfirmed,
    onMusicSettings: () => {
      bgm.stopBgm();
      props.onOpenMusicSettings();
    },
    onGrantReviewAccess: modals.openGrant,
    onLastNightInfo: announcements.length > 0 ? modals.openLookup : modals.showLastNightInfo,
    onLastNightDeaths: modals.showLastNightInfo,
    lastNightConfirmation: {
      ask: modals.askLastNightInfo,
      submit: (actionKey) =>
        submit(
          '确认昨夜信息',
          { type: 'werewolf.lastNightInfo.confirm', gameSequence: state.gameSequence },
          { actionKey, durable: true },
        ),
    },
    announcements,
    onAnnouncement: modals.showAnnouncement,
    onSelectMvp: hostFlow.openMvpSelection,
  });

  return {
    state,
    viewModel,
    shellModel: { ...shellModel, interactionTasks },
    roomCode,
    userId: user.id,
    roomId: room.roomId,
    isHost,
    remainingSeconds,
    voteDeadlineAt: nightState.voteDeadlineAt,
    nightStatusLine: nightState.completion,
    isOverdue,
    submit,
    bgm,
    roleCard: { viewing: roleViewing, roleId: myRole, seat: effectiveSeat },
    audioResume,
    night,
    sheriffElectionPanel,
    isSheriffDetailsVisible: sheriffDetails.isOpen,
    closeSheriffDetails: sheriffDetails.close,
    isSheriffVoteVisible: sheriffVote.isOpen,
    closeSheriffVote: sheriffVote.close,
    mvpSelection: hostFlow.mvpSelection,
    closeMvpSelection: hostFlow.closeMvpSelection,
    retrySettleKey: commandSubmitKey(WEREWOLF_ACTION_KEYS.retrySettle, '重新推进', (actionKey) => {
      const decisionId = state.display.retryDecisionId;
      if (!decisionId) throw new Error('[FAIL-FAST] Missing armed host retry');
      return submit('重新推进', { type: 'werewolf.phase.retrySettle', decisionId }, { actionKey });
    }),
    lastNightLookup: {
      open: modals.isLookupVisible && panelFlow.lastNightInfoConfirmed && announcements.length > 0,
      onClose: modals.closeLookup,
      announcements,
      showDeaths: modals.showLastNightInfo,
      showAnnouncement: modals.showAnnouncement,
    },
    reviewAccess: {
      overlay: review.overlay,
      isGrantVisible: modals.isGrantVisible,
      grantSeats: viewModel.seats
        .filter((seat) => seat.seat !== mySeat)
        .map((seat) => {
          const occupant = state.roster[seat.seat];
          if (occupant == null)
            throw new Error(`[FAIL-FAST] Seat ${seat.seat} projected without roster`);
          return {
            seat: seat.seat,
            displayName: isBotOccupant(occupant)
              ? getBotDisplayName(seat.seat)
              : occupant.profile.displayName,
          };
        }),
      closeGrant: modals.closeGrant,
      grantKey: modals.grantKey,
    },
    boardNominations,
  };
}
