/** Compose Undercover controls and projections into the existing RoomShell contract. */
import {
  getUndercoverRoleCounts,
  getUndercoverUserSeat,
  isBotSeat,
  type UndercoverRoleCounts,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';
import type { ReactNode } from 'react';

import { createRoomSeatPressHandler } from '@/features/room/controllers/createRoomSeatPressHandler';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import { useReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomRosterController } from '@/features/room/controllers/useRoomRosterController';
import { taskSubmit, useRoomTasks, viewingTasks } from '@/features/room/hooks/useRoomTasks';
import { createRoomProfileCardModel } from '@/features/room/model/createRoomProfileCardModel';
import { createRoomSeatConfirmationModel } from '@/features/room/model/createRoomSeatConfirmationModel';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { useRoomReview } from '@/features/room/review/useRoomReview';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { undercoverRoomImages } from '@/games/undercover/assets/revealArt';
import { useWarmImages } from '@/utils/useWarmImages';

import type { UndercoverRoomSession } from '../../model/UndercoverRoomSession';
import {
  createUndercoverRoomCapabilities,
  createUndercoverRoomShellModel,
  getUndercoverProfileTarget,
  getUndercoverSeatTapIntent,
} from '../undercoverRoomAdapter';
import { getUndercoverRoomCommandFailureMessage } from '../undercoverRoomCommandFailureMessage';
import {
  type UndercoverRoundControls,
  useUndercoverRoundControls,
} from './useUndercoverRoundControls';

interface UndercoverRoomScreenStateInput extends GameRoomScreenProps<'undercover'> {
  readonly session: UndercoverRoomSession;
  readonly review: RoomReviewContribution<UndercoverState>;
  readonly entryController: RoomEntryController;
  readonly readingInformation?: boolean;
}

/**
 * 卧底房间 Screen 的显式契约（P-2b，对齐狼人杀 WerewolfRoomScreenState 形态）：
 * Screen 需要的推导在本 hook 内组装，回合控制以 UndercoverRoundControls 契约嵌套。
 */
export interface UndercoverRoomScreenState {
  readonly state: UndercoverState;
  readonly shellModel: RoomShellModel;
  readonly controls: UndercoverRoundControls;
  readonly isControlled: boolean;
  /** 身份构成计数（引擎口径：卧底人数随总人数变化），供 BoardInfo 展示。 */
  readonly roleCounts: UndercoverRoleCounts;
  /** The shared review's dialog, export stage and share progress, for the game overlays. */
  readonly reviewOverlay: ReactNode;
}

export function useUndercoverRoomState({
  readingInformation,
  room,
  entryReason,
  onOpenUserSettings,
  onOpenRoomSettings,
  session,
  review: reviewContribution,
  entryController,
}: UndercoverRoomScreenStateInput): UndercoverRoomScreenState {
  const {
    user,
    state,
    revision,
    submit: dispatch,
    commands,
    submitOperation,
  } = useReadyRoomSession(session, getUndercoverRoomCommandFailureMessage);
  useWarmImages(undercoverRoomImages(state.config.hasBlank), 'undercover room', 'current');
  const isHost = state.hostUserId === user.id;
  const mySeat = getUndercoverUserSeat(state, user.id);
  const viewer: RoomViewer = { userId: user.id, isHost, seat: mySeat };
  const isLobby = state.phase === 'lobby';
  const bots = useBotTakeover({
    viewer,
    isBotSeat: (seat) => isBotSeat(state.roster, seat),
    gameName: 'Undercover',
  });
  const {
    share,
    titleActions: title,
    gachaStatus,
  } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '谁是卧底',
    isHost,
    entryReason,
  });
  // 座位 / 资料卡：资料卡全程可开（对齐狼人杀），故用 roster 控制器 + 本家能力表。
  const { seatController, profile, actions } = useRoomRosterController({
    supportsBots: true,
    session,
    user,
    mySeat,
    submitOperation,
    commands,
  });
  const gameDetails = useGameProfileDetails(profile.selection, '谁是卧底战绩', '本游戏局数');
  const capabilities = createUndercoverRoomCapabilities({
    ...actions,
    state,
    isHost,
    mySeat,
    configureGame: onOpenRoomSettings,
    shareRoom: share.open,
    openProfile: profile.open,
    takeOverBots: bots.capability,
  });
  const interactionTasks = useRoomTasks(
    {
      gameType: state.gameType,
      roomId: room.roomId,
      roomCode: room.roomCode,
      revision,
      viewer,
      controlledSeat: bots.controlledSeat,
      commands,
      connection: entryController.connection,
      reading: readingInformation || profile.selection !== null,
    },
    state.phase === 'viewing'
      ? viewingTasks(
          state.round.roundId,
          bots.effectiveSeat !== null && !state.round.confirmedSeats.includes(bots.effectiveSeat),
          'card',
          'undercover.role.viewed',
          isHost ? 'undercover.game.begin' : null,
          state.round.confirmedSeats.length === state.config.numberOfPlayers,
        )
      : isHost && state.phase === 'ongoing'
        ? [
            {
              decision: state.round.roundId,
              step: state.round.revelations.length,
              action: 'reveal',
              entry: 'seat',
              host: true,
              commands: ['undercover.round.reveal'],
            },
          ]
        : [],
  );
  const submit = taskSubmit(dispatch, interactionTasks);
  const controls = useUndercoverRoundControls({
    state,
    userId: user.id,
    controlledSeat: bots.controlledSeat,
    selectionTask: interactionTasks.find((task) => task.entry === 'seat'),
    submit,
    commands,
  });
  const review = useRoomReview({
    contribution: reviewContribution,
    state,
    viewer,
    roomId: room.roomId,
    roomCode: room.roomCode,
  });
  // 对局中（非选人）点座位只开资料卡；空位与禁用座位按共享规则提示。
  const onSeatPress = createRoomSeatPressHandler({
    isSetup: isLobby,
    inGameAction: (seat) => {
      const target = getUndercoverProfileTarget(state, seat);
      if (target === null) return false;
      profile.open(target);
      return true;
    },
    state,
    currentSeat: mySeat,
    resolveIntent: getUndercoverSeatTapIntent,
    profile,
    seatController,
  });
  const roleCounts = getUndercoverRoleCounts(state.config.numberOfPlayers, state.config.hasBlank);
  const shellModel: RoomShellModel = createUndercoverRoomShellModel({
    roomCode: room.roomCode,
    commands,
    viewer,
    capabilities,
    onBack: () => entryController.requestExit(capabilities.shouldConfirmExit),
    onTitlePress: title.handleTitlePress,
    user,
    gachaStatus,
    onUserActionPress: onOpenUserSettings,
    connection: entryController.connection,
    state,
    revision,
    controlledSeat: bots.controlledSeat,
    selectedSeat: controls.selectedSeat,
    isSelecting: controls.isSelecting,
    seatsVisuallyDisabled: false,
    onSeatPress: controls.isSelecting ? controls.selectSeat : onSeatPress,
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
    controls,
    review: review.entry,
    release: bots.release,
  });
  return {
    state,
    shellModel: { ...shellModel, interactionTasks },
    controls,
    isControlled: bots.controlledSeat !== null,
    roleCounts,
    reviewOverlay: review.overlay,
  };
}
