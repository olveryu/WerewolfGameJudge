/**
 * 组装共享房间控制器；猜猜我是谁只加当前视角的牌桌、本机排除标记和局中移出玩家。
 */

import {
  type ForeheadCommand,
  type ForeheadView,
  getForeheadCompletionRoundId,
  getForeheadOccupiedSeatCount,
  getForeheadUserSeat,
  isBotSeat,
} from '@game-judge/game-engine/games/forehead/public';
import { type ReactNode, useState } from 'react';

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
import type { StageTaskContext } from '@/features/room/hooks/useRoomTasks';
import {
  createViewProfilesCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import { getForeheadThemeArt } from '@/games/forehead/model/cardArt';
import { countsForForeheadStats } from '@/games/forehead/model/foreheadResult';
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import type { GameStatsRound } from '@/games/model/publicGameStats';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { useWarmImages } from '@/utils/useWarmImages';

import {
  createForeheadHostManagement,
  createForeheadRoomShellModel,
  createForeheadSeatRemoval,
  getForeheadProfileTarget,
  getForeheadSeatTapIntent,
} from '../foreheadRoomAdapter';
import { getForeheadRoomCommandFailureMessage } from '../foreheadRoomCommandFailureMessage';
import { buildForeheadStageHud } from '../foreheadStageHud';
import { type ForeheadStageModel, toForeheadStageModel } from '../foreheadStageModel';
import { type ForeheadMarks, useForeheadMarks } from './useForeheadMarks';

/**
 * 猜猜我是谁房间 Screen 的显式契约：领域推导（当前视角的牌桌、信息条、排除标记）
 * 全部在本 hook 内组装，Screen 只消费本接口渲染。末尾 return 不许 spread。
 */
export interface ForeheadRoomScreenState extends StageTaskContext {
  readonly state: ForeheadView;

  /** 进行中的牌桌，按本人或代控席位裁剪；大厅与终局为 null。 */
  readonly stage: ForeheadStageModel | null;
  /** 舞台信息条；与 stage 同时有无。 */
  readonly stageHud: RoomStageHudModel | null;
  /** 当前席位的本机排除标记；没有候选牌时为 null。 */
  readonly marks: ForeheadMarks | null;
  /** 本人有战绩可结算时，传入该局的标识。 */
  readonly finishedRound: GameStatsRound | null;
  /** 房主正在为下一局选词库（开始游戏的最后一步）。 */
  readonly isPickingThemes: boolean;
  readonly closeThemePicker: () => void;
  /** 从名单打开一位在座玩家的资料卡。 */
  readonly openSeatProfile: (seat: number) => void;
  readonly roomCode: string;
  readonly userId: string;
  readonly controlledSeat: number | null;
  /** 平台单飞提交：座位动作由调用点显式传 `{ controlledSeat }`，房主命令不传。 */
  readonly submit: ReadyRoomSession<ForeheadView, ForeheadCommand>['submit'];
  /** 房间键组：提交键从 RoomShell 的 provider 读它（components/keyGroup.tsx）。 */
  readonly commands: KeyGroup;
  readonly session: ForeheadRoomSession;
  /** 本局复盘弹窗、导出舞台与分享进度（平台 useRoomReview），放进房间 gameOverlays。 */
  readonly reviewOverlay: ReactNode;
}

/** 把当前就绪 session 绑定到房间壳控制器与命令上。 */
export function useForeheadRoomState(
  props: GameRoomScreenProps<'forehead'> & {
    readonly session: ForeheadRoomSession;
    readonly review: RoomReviewContribution<ForeheadView>;
    readonly entryController: RoomEntryController;
    readonly readingInformation?: boolean;
  },
): ForeheadRoomScreenState {
  const { session, room, entryController } = props;
  const { user, state, revision, submit, submitOperation, commands } = useReadyRoomSession(
    session,
    getForeheadRoomCommandFailureMessage,
  );
  // 所选词库的图片一次全部预热，顺序固定为牌库顺序：请求不透露谁拿了哪张牌。
  useWarmImages(
    state.config.themes.flatMap((theme) => getForeheadThemeArt(theme)),
    'forehead themes',
  );
  const isHost = state.hostUserId === user.id;
  const mySeat = getForeheadUserSeat(state, user.id);
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  const isLobby = state.phase.kind === 'lobby';
  // 选词库只属于打开它的那个大厅：开局或重开后，旧的选择不会再弹出来。
  const [pickingGame, setPickingGame] = useState<number | null>(null);
  // 机器人接管：房主随时可接管；失去房主身份或座位不再是机器人时由共享守卫释放。
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Forehead',
  });
  const { controlledSeat } = bots;
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '猜猜我是谁',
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
    hasOccupiedSeats: getForeheadOccupiedSeatCount(state) > 0,
    isRoomFull: getForeheadOccupiedSeatCount(state) === state.config.numberOfPlayers,
    configureGame: props.onOpenRoomSettings,
    shareRoom: share.open,
    seatRemoval: createForeheadSeatRemoval({ state, isHost, session }),
  });
  const gameDetails = useGameProfileDetails(profile.selection, '猜猜我是谁战绩', '本游戏局数');
  const stage = toForeheadStageModel(state, controlledSeat);
  const marks = useForeheadMarks({
    userId: user.id,
    roomId: room.roomId,
    gameSequence: state.gameSequence,
    themes: stage === null ? state.config.themes : stage.board.themes,
    panel:
      stage !== null && (stage.panel.kind === 'active' || stage.panel.kind === 'solved')
        ? stage.panel
        : null,
  });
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
    // 名单在局中和终局都能打开资料卡，房主从那里移出玩家。
    canViewProfiles: createViewProfilesCapability(true, profile.open),
    canTakeOverBots: bots.capability,
  };
  const defaultSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    state,
    currentSeat: mySeat,
    resolveIntent: getForeheadSeatTapIntent,
    profile,
    seatController,
  });
  const onSeatPress = (seat: number, disabledReason?: string) => {
    defaultSeatPress(seat, disabledReason);
  };
  const openSeatProfile = (seat: number) => {
    const target = getForeheadProfileTarget(state, seat);
    if (target === null) throw new Error(`[FAIL-FAST] Forehead seat ${seat} is empty`);
    if (capabilities.canViewProfiles.isAllowed) capabilities.canViewProfiles.execute(target);
  };
  const buildHostManagement = () =>
    createForeheadHostManagement({
      state,
      capabilities,
      submit,
      openThemePicker: () => setPickingGame(state.gameSequence),
    });

  const shellModel: RoomShellModel = createForeheadRoomShellModel({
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
  });
  return {
    state,
    shellModel,
    roomId: room.roomId,
    reading: props.readingInformation || profile.selection !== null,
    revision,
    stage,
    stageHud:
      stage === null
        ? null
        : buildForeheadStageHud(stage, marks, getForeheadOccupiedSeatCount(state)),
    marks,
    finishedRound:
      state.phase.kind === 'ended' &&
      !user.isAnonymous &&
      countsForForeheadStats(state.phase.result, user.id)
        ? { roomId: room.roomId, roundId: getForeheadCompletionRoundId(state.gameSequence) }
        : null,
    isPickingThemes: isLobby && isHost && pickingGame === state.gameSequence,
    closeThemePicker: () => setPickingGame(null),
    openSeatProfile,
    roomCode: room.roomCode,
    userId: user.id,
    controlledSeat,
    submit,
    commands,
    session,
    reviewOverlay: review.overlay,
  };
}
