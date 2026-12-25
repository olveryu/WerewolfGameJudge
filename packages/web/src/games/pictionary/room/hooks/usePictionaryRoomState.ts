/** Compose shared room controllers with Pictionary lobby and phase semantics. */

import {
  createPictionaryCommand,
  getPictionaryExpectedKind,
  getPictionaryOccupiedSeatCount,
  getPictionaryUserSeat,
  isBotSeat,
  isPictionaryRoomFull,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { type ReactNode, useMemo } from 'react';

import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import {
  type ReadyRoomSession,
  useReadyRoomSession,
} from '@/features/room/controllers/useReadyRoomSession';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomSetupController } from '@/features/room/controllers/useRoomSetupController';
import { taskSequence, taskSubmit, useStageTask } from '@/features/room/hooks/useRoomTasks';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { createControlledSeatModel } from '@/features/room/model/createControlledSeatModel';
import { createRoomProfileCardModel } from '@/features/room/model/createRoomProfileCardModel';
import { createRoomSeatConfirmationModel } from '@/features/room/model/createRoomSeatConfirmationModel';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { type RoomReviewController, useRoomReview } from '@/features/room/review/useRoomReview';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';

import {
  createPictionaryHostManagement,
  createPictionaryRoomShellModel,
  createPictionarySeatDataSource,
  getPictionarySeatTapIntent,
  PICTIONARY_DISPLAY_NAME,
} from '../pictionaryRoomAdapter';
import { getPictionaryRoomCommandFailureMessage } from '../pictionaryRoomCommandFailureMessage';
import { createPictionaryStageHud } from '../pictionaryStageHud';

interface UsePictionaryRoomScreenStateParams {
  readonly room: GameRoomScreenProps<'pictionary'>['room'];
  readonly entryReason: GameRoomScreenProps<'pictionary'>['entryReason'];
  readonly onOpenUserSettings: () => void;
  readonly onOpenRoomSettings: () => void;
  readonly entryController: RoomEntryController;
  readonly readingInformation?: boolean;
  readonly session: PictionaryRoomSession;
  readonly review: RoomReviewContribution<PictionaryState>;
}

/**
 * 画画接龙房间 Screen 的显式契约：Screen 需要的状态推导（含阶段截止 tick 与信息条）全部在本 hook 内组装。
 * 阶段组件 PictionaryStage 的内部交互状态（任务输入、提交）属组件自身。
 */
export interface PictionaryRoomScreenState {
  readonly shellModel: RoomShellModel;
  readonly state: PictionaryState;
  /** 作答 / 换棒阶段的信息条；大厅、画廊与终局不是舞台内容，为 null。 */
  readonly stageHud: RoomStageHudModel | null;
  /** 当前阶段剩余秒数；无截止阶段为 null。到期推进由服务端定时结算完成，任何手机都不发 expire。 */
  readonly remainingSeconds: number | null;
  /** 截止已过且宽限期已过：结算逾期，房主可见自救重试。 */
  readonly isOverdue: boolean;
  /** 已占座位数（引擎口径）。 */
  readonly occupiedSeatCount: number;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly userId: string;
  readonly isHost: boolean;
  readonly session: PictionaryRoomSession;
  /** 平台单飞漏斗：阶段组件的玩家 / 房主命令都经此发出。 */
  readonly submitSequence: ReadyRoomSession<
    PictionaryState,
    PictionaryPublicCommand
  >['submitSequence'];
  readonly submit: ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];
  /** 本局复盘的对话框 / 导出舞台，挂在房间的 gameOverlays。 */
  readonly reviewOverlay: ReactNode;
  /** 在某一册所在页打开本局复盘（画廊「分享本篇画册」）。 */
  readonly openReview: RoomReviewController['open'];
}

export function usePictionaryRoomState({
  readingInformation,
  room,
  entryReason,
  onOpenUserSettings,
  onOpenRoomSettings,
  entryController,
  session,
  review: reviewContribution,
}: UsePictionaryRoomScreenStateParams): PictionaryRoomScreenState {
  const { user, state, revision, submit, submitSequence, commands, submitOperation } =
    useReadyRoomSession(session, getPictionaryRoomCommandFailureMessage);
  const isHost = state.hostUserId === user.id;
  const mySeat = getPictionaryUserSeat(state, user.id);
  const viewer = useMemo(
    (): RoomViewer => ({ userId: user.id, isHost, seat: mySeat }),
    [isHost, mySeat, user.id],
  );
  const isLobby = state.phase === 'lobby';
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Pictionary',
  });
  const { controlledSeat, effectiveSeat } = bots;
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: PICTIONARY_DISPLAY_NAME,
    isHost,
    entryReason,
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
    hasOccupiedSeats: getPictionaryOccupiedSeatCount(state) > 0,
    isRoomFull: isPictionaryRoomFull(state),
    configureGame: onOpenRoomSettings,
    shareRoom: share.open,
  });
  const capabilities: RoomCapabilities = {
    ...setupCapabilities,
    canTakeOverBots: bots.capability,
  };
  // 倒计时只做展示：到期推进由服务端定时结算完成，任何手机都不发 expire。
  // isOverdue 是房主自救的共享判定：截止后宽限期已过、结算仍未到达。
  const { remainingSeconds, isOverdue } = useStageDeadline({
    deadlineAt: state.deadlineAt,
    refreshIntervalMs: state.phase === 'answering' ? 100 : 250,
  });
  const review = useRoomReview({
    contribution: reviewContribution,
    state,
    viewer,
    roomId: room.roomId,
    roomCode: room.roomCode,
  });
  const gameDetails = useGameProfileDetails(profile.selection, '画画接龙战绩', '本游戏局数');

  // 房主流程命令：不带接管座位（房主门只认未接管身份）。
  const startRound = (actionKey: string) =>
    submit('开始游戏', { type: 'pictionary.game.begin' }, { actionKey });
  const restartRound = (actionKey: string) =>
    submit('重新开始', createPictionaryCommand(state, { type: 'pictionary.game.restart' }, null), {
      actionKey,
    });

  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    state,
    currentSeat: mySeat,
    resolveIntent: getPictionarySeatTapIntent,
    profile,
    seatController,
  });
  const seatSource = useMemo(
    () => createPictionarySeatDataSource({ state, revision, myUserId: user.id, controlledSeat }),
    [controlledSeat, revision, state, user.id],
  );
  const shellModel: RoomShellModel = createPictionaryRoomShellModel({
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
    review: review.entry,
    buildHostManagement: () =>
      createPictionaryHostManagement({
        state,
        capabilities,
        startRound,
        restartRound,
      }),
    controlledSeat: createControlledSeatModel({
      controlledSeat,
      controlledBotName:
        controlledSeat !== null
          ? (seatSource.getSeat(controlledSeat).player?.displayName ?? null)
          : null,
      release: bots.release,
      gameName: 'Pictionary',
    }),
  });

  const interactionTasks = useStageTask(
    {
      shellModel,
      roomId: room.roomId,
      revision,
      reading: readingInformation || profile.selection !== null,
    },
    `${state.roundId}:${state.stepIndex}`,
    state.phase === 'answering' && effectiveSeat !== null
      ? state.readySeats.includes(effectiveSeat)
        ? 'answered'
        : 'ready'
      : null,
    [
      getPictionaryExpectedKind(state.stepIndex) === 'text'
        ? 'pictionary.text.submit'
        : 'pictionary.drawing.reserve',
    ],
  );
  return {
    shellModel: { ...shellModel, interactionTasks },
    state,
    stageHud: createPictionaryStageHud({
      state,
      remainingSeconds,
      seats: shellModel.seats.source,
    }),
    remainingSeconds,
    isOverdue,
    occupiedSeatCount: getPictionaryOccupiedSeatCount(state),
    effectiveSeat,
    controlledSeat,
    userId: user.id,
    isHost,
    session,
    submit: taskSubmit(submit, interactionTasks),
    submitSequence: taskSequence(submitSequence, interactionTasks[0]),
    reviewOverlay: review.overlay,
    openReview: review.open,
  };
}
