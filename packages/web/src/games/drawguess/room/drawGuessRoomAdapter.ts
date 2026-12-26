/**
 * 把你画我猜权威状态投影到共享座位表与房间外壳，不暴露答案。
 */

import {
  type DrawGuessCommand,
  type DrawGuessView,
  getDrawGuessOccupiedSeatCount,
} from '@game-judge/game-engine/games/drawguess/public';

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
  buildClearSeatsAction,
  buildFillBotsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMovesTask,
  restartConfirmation,
  seatShortageReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import {
  countSetting,
  createAdultWordsSettingRow,
  type RoomGameSetting,
} from '@/features/room/model/RoomGameSetting';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import { buildLobbyHostStartMessage } from '@/features/room/model/RoomPlayerActions';
import type { RoomProfileCardModel } from '@/features/room/model/RoomProfile';
import type {
  RoomSeatDataSource,
  RoomSeatStatusBadge,
} from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';

/** Public lobby timing and round settings, including fixed engine rules. */
export function createDrawGuessRoomSummarySettings(
  config: DrawGuessView['config'],
): readonly RoomGameSetting[] {
  return [
    countSetting('cards', '每人轮数', config.roundsPerDrawer, '轮'),
    countSetting('sand', '选词时限', config.wordSelectSeconds, '秒'),
    countSetting('brush', '作画时限', config.drawingDurationSeconds, '秒'),
    countSetting('lamp', '提示间隔', config.hintRevealIntervalSeconds, '秒'),
    countSetting('scroll', '结算展示', config.roundEndSeconds, '秒'),
    createAdultWordsSettingRow(config),
  ];
}

/** 为共享资料卡控件返回公开的席位身份。 */
const getDrawGuessProfileTarget = (state: DrawGuessView, seat: number): RoomProfileTarget | null =>
  getRoomProfileTarget(state.roster, seat);

/**
 * The drawer is this step's only actor (primary, like Decrypto's clue giver); a guesser who got
 * it is done. Guessers still guessing carry no badge.
 */
function drawGuessSeatStatusBadge(state: DrawGuessView, seat: number): RoomSeatStatusBadge | null {
  const phase = state.phase;
  if ((phase.kind === 'wordSelect' || phase.kind === 'drawing') && phase.drawerSeat === seat)
    return { label: '画手中', tone: 'primary' };
  if (phase.kind === 'drawing' && phase.guessedSeats.includes(seat))
    return { label: '已猜中', tone: 'success' };
  return null;
}

/** 创建共享座位表数据源：含画手/已猜中状态徽标。 */
export interface DrawGuessSeatSourceInput {
  readonly state: DrawGuessView;
  readonly revision: number;
  readonly userId: string;
  readonly controlledSeat: number | null;
}

/** Project DrawGuess seating into the shared room seat-tap contract. */
export const getDrawGuessSeatTapIntent = createRoomSeatTapIntentResolver(getDrawGuessProfileTarget);

function createDrawGuessSeatDataSource(input: DrawGuessSeatSourceInput): RoomSeatDataSource {
  const { state, revision, userId, controlledSeat } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    roster: state.roster,
    viewerUserId: userId,
    controlledSeat,
    isLobby: state.phase.kind === 'lobby',
    gameName: 'DrawGuess',
    resolveStatusBadge: (seat) => drawGuessSeatStatusBadge(state, seat),
  });
}

export interface DrawGuessRoomShellModelInput extends Omit<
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
  readonly state: DrawGuessView;
  readonly revision: number;
  readonly controlledSeat: number | null;
  readonly seatController: RoomSeatController;
  readonly profileSelection: RoomProfileSelection | null;
  readonly gameDetails?: RoomProfileCardModel['gameDetails'];
  readonly onProfileClose: () => void;
  readonly onProfileLeaveSeat: () => void;
  readonly isLobby: boolean;
  readonly releaseBot: () => void;
  /** The shared review entry for this viewer; present exactly once the game has ended. */
  readonly review: RoomReviewEntry | null;
}

export interface DrawGuessHostManagementInput {
  readonly state: DrawGuessView;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats'
  >;
  readonly submit: (
    label: string,
    command: DrawGuessCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
}

/** Assembles the DrawGuess host panel for the current phase. Host gating belongs to the shell factory. */
export function createDrawGuessHostManagement(
  input: DrawGuessHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities } = input;
  const roomActions: RoomHostAction[] = [];
  if (capabilities.canConfigureGame.isAllowed)
    roomActions.push(buildRoomConfigAction({ onPress: capabilities.canConfigureGame.execute }));
  if (capabilities.canFillBots.isAllowed)
    roomActions.push(buildFillBotsAction({ submit: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ submit: capabilities.canClearSeats.execute }));
  const occupiedSeatCount = getDrawGuessOccupiedSeatCount(state);
  if (state.phase.kind === 'lobby') {
    const canStart = occupiedSeatCount === state.config.numberOfPlayers;
    const startDisabledReason = canStart
      ? null
      : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
    const submitStart = (actionKey: string) =>
      input.submit('开始游戏', { type: 'drawguess.game.begin' }, { actionKey });
    const startAction = buildStartGameAction({
      confirmation: { title: HOST_FLOW_CONFIRM.startTitle, body: '将开始本局绘画猜词' },
      submit: submitStart,
      isEnabled: canStart,
      disabledReason: startDisabledReason,
    });
    return {
      task: hostActionTask(HOST_ACTION_KEYS.startGame),
      pendingActionKeys: [HOST_ACTION_KEYS.startGame],
      actions: [startAction, ...roomActions],
    };
  }
  const expectedPhase = state.phase.kind === 'ended' ? 'ended' : 'playing';
  const restart = buildResetToLobbyAction({
    category: expectedPhase === 'ended' ? 'host' : 'danger',
    confirmation: restartConfirmation(expectedPhase === 'ended', {
      clear: '本局画作、猜词记录和比分',
      noRecord: true,
    }),
    submit: (actionKey) =>
      input.submit(
        '重新开始',
        {
          type: 'drawguess.game.restart',
          gameSequence: state.gameSequence,
          expectedPhase,
        },
        { actionKey },
      ),
  });
  if (state.phase.kind === 'ended') {
    return {
      // 结束页房主只剩「重新开始」（available，次键）；复盘是所有人查阅栏里的查阅键，不是房主任务（docs/room-action-zone-design.md A23）。
      task: hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]),
      pendingActionKeys: [],
      actions: [restart],
    };
  }
  return {
    task: null,
    pendingActionKeys: [],
    actions: [...roomActions, restart],
  };
}

/** Ended: every viewer, the host included, opens the review from the lookup bar (docs/room-action-zone-design.md A23). */
function createDrawGuessPlayerActions(
  state: DrawGuessView,
  review: RoomReviewEntry | null,
): readonly RoomPlayerAction[] {
  return state.phase.kind === 'ended'
    ? [buildRequiredReviewButton(review, { gameType: 'drawguess', phase: state.phase.kind })]
    : [];
}

/** Assembles the DrawGuess RoomShellModel from the hook's projections. */
export function createDrawGuessRoomShellModel(input: DrawGuessRoomShellModelInput): RoomShellModel {
  const { state } = input;
  const seatSource = createDrawGuessSeatDataSource({
    state,
    revision: input.revision,
    userId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'drawguess',
    isAudioPlaying: false,
    seatSource,
    phase: state.phase.kind,
    step: null,
    seatConfirmation: createRoomSeatConfirmationModel(input.seatController),
    profile: createRoomProfileCardModel({
      selection: input.profileSelection,
      capabilities: input.capabilities,
      onClose: input.onProfileClose,
      onLeaveSeat: input.onProfileLeaveSeat,
      gameDetails: input.gameDetails,
    }),
    playerActions: {
      // 进行中阶段是舞台内容：底部为空，结算等待由信息条的「结算」倒计时承载。
      message: buildLobbyHostStartMessage({ isLobby: input.isLobby, viewer: input.viewer }),
      progress: null,
      actions: createDrawGuessPlayerActions(state, input.review),
      group: null,
    },
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.releaseBot,
      gameName: 'DrawGuess',
    }),
  });
}
