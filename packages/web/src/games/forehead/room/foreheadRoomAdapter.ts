/**
 * 把猜猜我是谁权威状态投影到共享座位表与房间外壳。
 */

import {
  type ForeheadCommand,
  type ForeheadConfig,
  type ForeheadView,
  getForeheadOccupiedSeatCount,
} from '@game-judge/game-engine/games/forehead/public';

import type {
  RoomProfileSelection,
  RoomSeatRemoval,
} from '@/features/room/controllers/useRoomProfileController';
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
  buildSkipTurnAction,
  buildStartGameAction,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMovesTask,
  seatShortageReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { RoomGameSetting } from '@/features/room/model/RoomGameSetting';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import type { RoomMenuEntryAction } from '@/features/room/model/RoomMenu';
import { getRoomOccupantUserId } from '@/features/room/model/RoomOccupant';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
} from '@/features/room/model/RoomPlayerActions';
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
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import { countForeheadCards, nameForeheadThemes } from '@/games/forehead/model/themes';
import { TESTIDS } from '@/testids';

import { type ForeheadStageModel, getForeheadBoardSeat } from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';

/** 为共享资料卡控件返回公开的席位身份。 */
export const getForeheadProfileTarget = (
  state: ForeheadView,
  seat: number,
): RoomProfileTarget | null => getRoomProfileTarget(state.roster, seat);

export interface ForeheadSeatSourceInput {
  readonly state: ForeheadView;
  readonly revision: number;
  readonly userId: string;
  readonly controlledSeat: number | null;
}

/** Project Forehead seating into the shared room seat-tap contract. */
export const getForeheadSeatTapIntent = createRoomSeatTapIntentResolver(getForeheadProfileTarget);

function createForeheadSeatDataSource(input: ForeheadSeatSourceInput): RoomSeatDataSource {
  const { state, revision, userId, controlledSeat } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    roster: state.roster,
    viewerUserId: userId,
    controlledSeat,
    isLobby: state.phase.kind === 'lobby',
    gameName: 'Forehead',
    resolveStatusBadge: (seat) => resolveSeatBadge(state, seat),
  });
}

/** The roster's word for a seated player who is done; only a running game's roster shows one. */
function resolveSeatBadge({ phase }: ForeheadView, seat: number): RoomSeatStatusBadge | null {
  return phase.kind === 'playing' && getForeheadBoardSeat(phase.board, seat).status === 'solved'
    ? { label: '已猜中', tone: 'success' }
    : null;
}

/** The settings rows of the lobby summary and the in-game configuration. */
export function createForeheadSummarySettings(config: ForeheadConfig): readonly RoomGameSetting[] {
  // The packs themselves are named in the content beside this row, whose cell is half a card wide.
  return [{ label: '词库', value: countForeheadCards(config.themes) }];
}

/** Why the room cannot start yet; null once every seat is taken. */
function getForeheadSeatShortage(state: ForeheadView): string | null {
  const { numberOfPlayers } = state.config;
  const occupied = getForeheadOccupiedSeatCount(state);
  return occupied === numberOfPlayers ? null : seatShortageReason(numberOfPlayers, occupied);
}

type ForeheadPlayingPhase = Extract<ForeheadView['phase'], { kind: 'playing' }>;

/** What removing a seated player changes, by where that player stands in the game. */
function describeRemoval({ board }: ForeheadPlayingPhase, seat: number) {
  switch (getForeheadBoardSeat(board, seat).status) {
    case 'active':
      return '移出后转为旁观，本局不能再入座，也不参加排名。';
    case 'solved':
      return '移出后转为旁观，已猜中的成绩和名次保留。';
    case 'exited':
      throw new Error(`[FAIL-FAST] Forehead seat ${seat} has already left`);
  }
}

/**
 * The host's removal of a seated player while a game runs; the lobby uses the platform's kick, and
 * an ended game goes back to the lobby first. Null for a target whose seat has changed hands since
 * the card opened.
 */
export function createForeheadSeatRemoval({
  state,
  isHost,
  session,
}: {
  readonly state: ForeheadView;
  readonly isHost: boolean;
  readonly session: Pick<ForeheadRoomSession, 'dispatch'>;
}): RoomSeatRemoval<ForeheadView> | null {
  const { phase, gameSequence, roster } = state;
  if (!isHost || phase.kind !== 'playing') return null;
  return ({ seat, occupant }) => {
    const live = getRoomProfileTarget(roster, seat);
    const expectedUserId = getRoomOccupantUserId(occupant);
    if (live === null || getRoomOccupantUserId(live.occupant) !== expectedUserId) return null;
    const consequence = describeRemoval(phase, seat);
    return {
      // With the consequence in it: a player who solves meanwhile makes the question a new one.
      subject: [gameSequence, seat, expectedUserId ?? 'bot', consequence].join(':'),
      consequence,
      execute: () =>
        session.dispatch(
          {
            type: 'forehead.player.remove',
            gameSequence,
            expectedPhase: 'playing',
            seat,
            expectedUserId,
          },
          { controlledSeat: null, label: '移出玩家', durable: false },
        ),
    };
  };
}

export interface ForeheadRoomShellModelInput extends Omit<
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
  readonly state: ForeheadView;
  readonly revision: number;
  readonly controlledSeat: number | null;
  readonly seatController: RoomSeatController;
  readonly profileSelection: RoomProfileSelection | null;
  readonly gameDetails: Parameters<typeof createRoomProfileCardModel>[0]['gameDetails'];
  readonly onProfileClose: () => void;
  readonly onProfileLeaveSeat: () => void;
  readonly isLobby: boolean;
  readonly releaseBot: () => void;
  /** 本局复盘入口（平台 useRoomReview）；没有可复盘的对局时为 null。 */
  readonly review: RoomReviewEntry | null;
}

export interface ForeheadHostManagementInput {
  readonly state: ForeheadView;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'
  >;
  readonly submit: (
    label: string,
    command: ForeheadCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
}

/** The question names the seat; another turn, or the end of the game, withdraws it. */
function buildForeheadSkipAction(
  input: ForeheadHostManagementInput,
  board: ForeheadPlayingPhase['board'],
): RoomHostAction {
  const { gameSequence } = input.state;
  const { turnSequence, currentSeat } = board;
  return buildSkipTurnAction({
    confirmation: {
      title: `跳过 ${currentSeat + 1} 号本回合？`,
      body: '本回合已加的 🍅 保留，下圈仍可行动。',
      confirmLabel: '跳过',
      subject: `${gameSequence}:${turnSequence}`,
    },
    submit: (actionKey) =>
      input.submit(
        '跳过本回合',
        { type: 'forehead.turn.skip', gameSequence, turnSequence, seat: currentSeat },
        { actionKey },
      ),
  });
}

function buildForeheadRestartAction(
  input: ForeheadHostManagementInput,
  expectedPhase: 'playing' | 'ended',
): RoomHostAction {
  const { gameSequence } = input.state;
  const wasEnded = expectedPhase === 'ended';
  return buildResetToLobbyAction({
    // Mid-round a reset aborts the round (red entry); after the round it is the next step.
    category: wasEnded ? 'host' : 'danger',
    // The action declares its confirmation; the surface presenting it (action zone or menu) asks.
    confirmation: {
      title: '重新开始？',
      body: wasEnded
        ? '保留座位和配置，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
        : '保留座位和配置，清除本局并回到准备。本局不会计入战绩和奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
      subject: `${gameSequence}:${expectedPhase}`,
    },
    submit: (actionKey) =>
      input.submit(
        '重新开始',
        { type: 'forehead.game.restart', gameSequence, expectedPhase },
        { actionKey },
      ),
  });
}

/** Assembles the Forehead host actions for the current phase: the task stands in the action zone, the rest in the menu. Host gating belongs to the shell factory. */
export function createForeheadHostManagement(
  input: ForeheadHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities } = input;
  const roomActions: RoomHostAction[] = [];
  if (capabilities.canConfigureGame.isAllowed)
    roomActions.push(buildRoomConfigAction({ onPress: capabilities.canConfigureGame.execute }));
  if (capabilities.canFillBots.isAllowed)
    roomActions.push(buildFillBotsAction({ submit: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ submit: capabilities.canClearSeats.execute }));
  if (state.phase.kind === 'lobby') {
    const { gameSequence } = state;
    const { themes } = state.config;
    const shortage = getForeheadSeatShortage(state);
    const startAction = buildStartGameAction({
      // The packs are ticked in the lobby card; the question repeats what will be dealt.
      confirmation: {
        title: HOST_FLOW_CONFIRM.startTitle,
        body: `词库：${nameForeheadThemes(themes)}，${countForeheadCards(themes)}`,
      },
      submit: (actionKey) =>
        input.submit(
          '开始游戏',
          { type: 'forehead.game.begin', gameSequence, expectedPhase: 'lobby' },
          { actionKey },
        ),
      isEnabled: shortage === null,
      disabledReason: shortage,
    });
    return {
      task: hostActionTask(HOST_ACTION_KEYS.startGame),
      pendingActionKeys: [HOST_ACTION_KEYS.startGame],
      actions: [startAction, ...roomActions],
    };
  }
  if (state.phase.kind === 'ended') {
    return {
      // The ended host task is restart, a secondary move; the review is everyone's lookup.
      task: hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]),
      pendingActionKeys: [],
      actions: [buildForeheadRestartAction(input, 'ended')],
    };
  }
  // 局中房主只从顶部菜单管理：跳过当前回合，或中止本局。
  return {
    task: null,
    actions: [
      ...roomActions,
      buildForeheadSkipAction(input, state.phase.board),
      buildForeheadRestartAction(input, 'playing'),
    ],
  };
}

/**
 * 「恢复全部排除」 in the room menu, for a seat that is still guessing: every card it crossed out
 * by hand comes back; a card it guessed wrong stays locked. Null for every other viewer.
 */
export function buildForeheadRestoreMarksEntry(
  stage: ForeheadStageModel | null,
  marks: ForeheadMarks | null,
): RoomMenuEntryAction | null {
  if (stage === null || marks === null || stage.panel.kind !== 'active') return null;
  const count = marks.excludedIds.size;
  return {
    key: 'restore-marks',
    label: '恢复全部排除',
    icon: 'arrow-undo-outline',
    category: 'resource',
    testID: TESTIDS.foreheadRestoreMarks,
    confirmation: {
      title: '恢复全部排除？',
      body: `手动排除的 ${count} 张牌回到可选；猜错的牌不变。`,
      confirmLabel: '恢复',
      // Another seat or another count is another question.
      subject: [stage.gameSequence, stage.panel.seat, count].join(':'),
    },
    press:
      count === 0
        ? { kind: 'blocked', reason: '没有手动排除的牌' }
        : { kind: 'open', onPress: marks.restoreAll },
  };
}

/** Assembles the Forehead RoomShellModel from the hook's projections. */
export function createForeheadRoomShellModel(input: ForeheadRoomShellModelInput): RoomShellModel {
  const { state } = input;
  const seatSource = createForeheadSeatDataSource({
    state,
    revision: input.revision,
    userId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'forehead',
    isAudioPlaying: false,
    seatSource,
    phase: state.phase.kind,
    step: null,
    seatConfirmation: createRoomSeatConfirmationModel(input.seatController),
    profile: createRoomProfileCardModel({
      selection: input.profileSelection,
      gameDetails: input.gameDetails,
      capabilities: input.capabilities,
      onClose: input.onProfileClose,
      onLeaveSeat: input.onProfileLeaveSeat,
    }),
    playerActions: {
      // 玩家行动必须声明 audience（participant / host / anyone），壳工厂按 viewer 校验。
      message:
        state.phase.kind === 'ended'
          ? buildEndedWaitingMessage({ isEnded: true, viewer: input.viewer })
          : buildLobbyHostStartMessage({ isLobby: input.isLobby, viewer: input.viewer }),
      progress: null,
      // 本局复盘对所有人（房主在内）住查阅栏的复盘位。
      actions: [
        ...(state.phase.kind === 'ended'
          ? [
              buildRequiredReviewButton(input.review, {
                gameType: 'forehead',
                phase: state.phase.kind,
              }),
            ]
          : []),
      ],
      group: null,
    },
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.releaseBot,
      gameName: 'Forehead',
    }),
  });
}
