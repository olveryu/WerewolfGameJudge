/**
 * 组装共享房间控制器；画里有话只负责舞台阶段与截止推进。
 */

import {
  type DrawbluffCommand,
  drawbluffStageLimit,
  type DrawbluffView,
  type DrawbluffViewModel,
  getDrawbluffOccupiedSeatCount,
  getDrawbluffUserSeat,
  getDrawbluffViewModel,
  isBotSeat,
} from '@game-judge/game-engine/games/drawbluff/public';
import type { ReactNode } from 'react';

import type { KeyGroup } from '@/components/keyGroup';
import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import {
  type ReadyRoomSession,
  useReadyRoomSession,
} from '@/features/room/controllers/useReadyRoomSession';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomSetupController } from '@/features/room/controllers/useRoomSetupController';
import { taskSubmit, useStageTask } from '@/features/room/hooks/useRoomTasks';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';

import {
  createDrawbluffHostManagement,
  createDrawbluffRoomShellModel,
  getDrawbluffSeatTapIntent,
} from '../drawbluffRoomAdapter';
import { getDrawbluffRoomCommandFailureMessage } from '../drawbluffRoomCommandFailureMessage';
import { createDrawbluffStageHud } from '../drawbluffStageHud';

/**
 * 画里有话房间 Screen 的显式契约：领域推导（视图模型、阶段截止）
 * 全部在本 hook 内组装，Screen 只消费本接口渲染。末尾 return 不许 spread。
 */
export interface DrawbluffRoomScreenState {
  readonly state: DrawbluffView;
  readonly shellModel: RoomShellModel;
  /** 进行中阶段的信息条；大厅与终局不是舞台内容，为 null。 */
  readonly stageHud: RoomStageHudModel | null;
  readonly remainingSeconds: number | null;
  /** 当前视角的视图模型（按有效席位裁剪）。 */
  readonly viewModel: DrawbluffViewModel;
  readonly roomCode: string;
  readonly roomId: string;
  readonly userId: string;
  readonly mySeat: number | null;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly isHost: boolean;
  /** 平台单飞提交：座位动作由调用点显式传 `{ controlledSeat }`，房主命令不传。 */
  readonly submit: ReadyRoomSession<DrawbluffView, DrawbluffCommand>['submit'];
  readonly submitSequence: ReadyRoomSession<DrawbluffView, DrawbluffCommand>['submitSequence'];
  /** 房间键组：提交键从 RoomShell 的 provider 读它（components/keyGroup.tsx）。 */
  readonly commands: KeyGroup;
  readonly session: DrawbluffRoomSession;
  /** 本局复盘弹窗、导出舞台与分享进度（平台 useRoomReview），放进房间 gameOverlays。 */
  readonly reviewOverlay: ReactNode;
}

/** 把当前就绪 session 绑定到房间壳控制器与命令上。 */
export function useDrawbluffRoomState(
  props: GameRoomScreenProps<'drawbluff'> & {
    readonly session: DrawbluffRoomSession;
    readonly review: RoomReviewContribution<DrawbluffView>;
    readonly entryController: RoomEntryController;
    readonly readingInformation?: boolean;
  },
): DrawbluffRoomScreenState {
  const { session, room, entryController } = props;
  const { user, state, revision, submit, submitSequence, submitOperation, commands } =
    useReadyRoomSession(session, getDrawbluffRoomCommandFailureMessage);
  const isHost = state.hostUserId === user.id;
  const mySeat = getDrawbluffUserSeat(state, user.id);
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  const isLobby = state.phase.kind === 'lobby';
  const { remainingSeconds } = useStageDeadline({
    deadlineAt: state.match?.deadlineAt ?? null,
    refreshIntervalMs: 100,
  });
  // 机器人接管：房主随时可接管；失去房主身份或座位不再是机器人时由共享守卫释放。
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Drawbluff',
  });
  const { controlledSeat, effectiveSeat } = bots;
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '画里有话',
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
    hasOccupiedSeats: getDrawbluffOccupiedSeatCount(state) > 0,
    isRoomFull: getDrawbluffOccupiedSeatCount(state) === state.config.numberOfPlayers,
    configureGame: props.onOpenRoomSettings,
    shareRoom: share.open,
  });
  const gameDetails = useGameProfileDetails(profile.selection, '画里有话战绩', '本游戏局数');
  const viewModel = getDrawbluffViewModel(state, effectiveSeat);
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
    canTakeOverBots: bots.capability,
  };
  const defaultSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    state,
    currentSeat: mySeat,
    resolveIntent: getDrawbluffSeatTapIntent,
    profile,
    seatController,
  });
  const onSeatPress = (seat: number, disabledReason?: string) => {
    defaultSeatPress(seat, disabledReason);
  };
  const buildHostManagement = () =>
    createDrawbluffHostManagement({
      state,
      capabilities,
      submit,
    });

  const shellModel: RoomShellModel = createDrawbluffRoomShellModel({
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
  });
  const match = state.match;
  const decisionId = JSON.stringify([
    state.gameSequence,
    match?.round,
    match?.pictureIndex,
    match?.stage,
  ]);
  const handIn = handInOffer(match, effectiveSeat, isHost);
  const interactionTasks = useStageTask(
    {
      shellModel,
      roomId: room.roomId,
      revision,
      reading: props.readingInformation || profile.selection !== null,
    },
    decisionId,
    handIn === null ? null : handIn.answered ? 'answered' : 'ready',
    handIn ? [handIn.command] : [],
    match?.stage === 'reveal',
  );
  return {
    state,
    shellModel: { ...shellModel, interactionTasks },
    stageHud: createStageHud(state, shellModel, remainingSeconds),
    remainingSeconds,
    viewModel,
    roomCode: room.roomCode,
    userId: user.id,
    roomId: room.roomId,
    mySeat,
    effectiveSeat,
    controlledSeat,
    isHost,
    submit: taskSubmit(submit, interactionTasks),
    submitSequence,
    commands,
    session,
    reviewOverlay: review.overlay,
  };
}

function handInOffer(
  match: DrawbluffView['match'],
  seat: number | null,
  isHost: boolean,
): { command: DrawbluffCommand['type']; answered: boolean } | null {
  if (match === null || match.collecting) return null;
  if (match.stage === 'reveal')
    return isHost ? { command: 'drawbluff.picture.advance', answered: false } : null;
  if (seat === null || !match.seats.includes(seat)) return null;
  switch (match.stage) {
    case 'wordSelect':
      return match.selectedWordSeats.includes(seat)
        ? null
        : { command: 'drawbluff.word.choose', answered: false };
    case 'drawing':
      return {
        command: 'drawbluff.task.ready',
        answered: match.submittedDrawingSeats.includes(seat),
      };
    case 'writing':
    case 'voting':
      if (match.currentPicture === null || match.currentPicture.artistSeat === seat) return null;
      if (match.stage === 'voting' && !match.ownVoterSeats.includes(seat)) return null;
      return match.stage === 'writing'
        ? {
            command: 'drawbluff.task.ready',
            answered: match.submittedAnswerSeats.includes(seat),
          }
        : { command: 'drawbluff.vote.submit', answered: match.submittedVoteSeats.includes(seat) };
    default:
      return null;
  }
}

function createStageHud(
  state: DrawbluffView,
  shellModel: RoomShellModel,
  remainingSeconds: number | null,
): RoomStageHudModel | null {
  if (state.phase.kind !== 'playing') return null;
  if (state.match === null) throw new Error('[FAIL-FAST] drawbluff(hud): stage without a match');
  return createDrawbluffStageHud({
    match: state.match,
    stageLimitSeconds: drawbluffStageLimit(state.config, state.match.stage),
    seats: shellModel.seats.source,
    remainingSeconds,
  });
}
