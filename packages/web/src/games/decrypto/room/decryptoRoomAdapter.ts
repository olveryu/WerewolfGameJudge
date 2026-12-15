/**
 * 把解码战权威状态投影到共享座位表与房间外壳。
 */

import {
  type DecryptoCommand,
  type DecryptoState,
  type DecryptoView,
  getDecryptoOccupiedSeatCount,
} from '@game-judge/game-engine/games/decrypto/public';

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
  seatShortageReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction } from '@/features/room/model/RoomAction';
import type { RoomCapabilities, RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import {
  createAdultWordsSettingRow,
  type RoomGameSetting,
} from '@/features/room/model/RoomGameSetting';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomSeatStatusBadge } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { submissionStatusBadge } from '@/features/room/model/RoomStage';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';

import { isDecryptoGuessDone } from '../model/decryptoTask';
import { requireDecryptoPlayingView } from './decryptoPlayingView';

/** 为共享资料卡控件返回公开的席位身份。 */
const getDecryptoProfileTarget = (state: DecryptoState, seat: number): RoomProfileTarget | null =>
  getRoomProfileTarget(state.roster, seat);

export interface DecryptoSeatSourceInput {
  readonly state: DecryptoView;
  readonly revision: number;
  readonly userId: string;
  readonly controlledSeat: number | null;
}

/** Project Decrypto seating into the shared room seat-tap contract. */
export const getDecryptoSeatTapIntent = createRoomSeatTapIntentResolver(getDecryptoProfileTarget);

const DECRYPTO_GUESS_LABELS = { done: '已提交答案', pending: '待提交答案' } as const;
const DECRYPTO_TIEBREAK_LABELS = { done: '加赛答案已交', pending: '待提交加赛答案' } as const;

function teamName(team: 'blue' | 'purple'): string {
  return team === 'blue' ? '蓝队' : '紫队';
}

function getSeatStatusBadge(state: DecryptoView, seat: number): RoomSeatStatusBadge | null {
  if (state.phase.kind === 'teams') {
    const team = state.phase.assignments[seat];
    return team === undefined ? null : { label: teamName(team), tone: 'info' };
  }
  if (state.phase.kind !== 'playing' && state.phase.kind !== 'ended') return null;
  // Submission flags come from the authoritative view, so an opponent's hidden answers still
  // show as handed in.
  const { game, submissions, encryptors } = requireDecryptoPlayingView(state, state.phase.game);
  const team = game.assignments[seat];
  if (team === undefined) return null;
  const isEncryptor = encryptors[team] === seat;
  const submitted = submissions[team];
  switch (game.step) {
    case 'encrypt':
      if (isEncryptor)
        return {
          label: submitted.clues ? '线索已提交' : '待提交线索',
          tone: submitted.clues ? 'success' : 'primary',
        };
      return { label: '等待出题', tone: 'muted' };
    case 'guess': {
      if (isEncryptor) return { label: '本队出题人', tone: 'muted' };
      return submissionStatusBadge(
        DECRYPTO_GUESS_LABELS,
        isDecryptoGuessDone(submissions, team, game.round),
      );
    }
    case 'reveal':
      return { label: '逐步揭晓', tone: 'info' };
    case 'continue':
      if (game.outcome === null) return { label: '本轮完成', tone: 'muted' };
      if (game.outcome === 'shared') return { label: '共同获胜', tone: 'success' };
      return game.outcome === team
        ? { label: '本队获胜', tone: 'success' }
        : { label: '对方获胜', tone: 'danger' };
    case 'tiebreakSubmit':
      return submissionStatusBadge(DECRYPTO_TIEBREAK_LABELS, submitted.tiebreak);
    case 'tiebreakJudge':
      return { label: '房主判定中', tone: 'info' };
  }
}

function createDecryptoSeatDataSource(input: DecryptoSeatSourceInput): RoomSeatDataSource {
  const { state, revision, userId, controlledSeat } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    roster: state.roster,
    viewerUserId: userId,
    controlledSeat,
    isLobby: state.phase.kind === 'lobby',
    gameName: 'Decrypto',
    resolveSecondaryLabel: (seat) => {
      if (state.phase.kind === 'playing' || state.phase.kind === 'ended') {
        const team = state.phase.game.assignments[seat];
        return team === undefined ? null : teamName(team);
      }
      return null;
    },
    resolveStatusBadge: (seat) => getSeatStatusBadge(state, seat),
  });
}

export interface DecryptoRoomShellModelInput extends Omit<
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
  readonly state: DecryptoView;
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

export interface DecryptoHostManagementInput {
  readonly state: DecryptoState;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'
  >;
  readonly submit: (
    label: string,
    command: DecryptoCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
}

function createDecryptoHostTools(input: DecryptoHostManagementInput): RoomHostAction[] {
  const { state } = input;
  const actions: RoomHostAction[] = [];
  // Word preparation can stall on the word source: the host aborts it from the menu with the
  // same restart as mid-game.
  if (state.phase.kind === 'playing' || state.phase.kind === 'preparing')
    actions.push(buildDecryptoRestartAction(input));
  return actions;
}

function buildDecryptoRestartAction(input: DecryptoHostManagementInput): RoomHostAction {
  const { state } = input;
  const wasEnded = state.phase.kind === 'ended';
  return buildResetToLobbyAction({
    category: wasEnded ? 'host' : 'danger',
    confirmation: {
      title: '重新开始？',
      body: wasEnded
        ? '保留座位和配置，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
        : '保留座位和配置，清除本局并回到准备。本局中止，不结算完成奖励。',
      tone: 'danger',
      confirmLabel: '重新开始',
    },
    submit: (actionKey) =>
      input.submit(
        '重新开始',
        { type: 'decrypto.game.restart', gameSequence: state.gameSequence, wasEnded },
        { actionKey },
      ),
  });
}

/** The room summary's settings rows, read by the lobby summary and the in-game configuration. */
export function createDecryptoRoomSummarySettings(
  config: DecryptoState['config'],
): readonly RoomGameSetting[] {
  return [
    { label: '出题模式', value: config.encryptorMode === 'rotating' ? '随机轮换' : '固定出题' },
    createAdultWordsSettingRow(config),
  ];
}

/** Assembles the Decrypto host panel for the current phase. Host gating belongs to the shell factory. */
export function createDecryptoHostManagement(
  input: DecryptoHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities } = input;
  const tools = createDecryptoHostTools(input);
  const roomActions: RoomHostAction[] = [];
  if (capabilities.canConfigureGame.isAllowed)
    roomActions.push(buildRoomConfigAction({ onPress: capabilities.canConfigureGame.execute }));
  if (capabilities.canFillBots.isAllowed)
    roomActions.push(buildFillBotsAction({ submit: capabilities.canFillBots.execute }));
  if (capabilities.canClearSeats.isAllowed)
    roomActions.push(buildClearSeatsAction({ submit: capabilities.canClearSeats.execute }));
  const occupiedSeatCount = getDecryptoOccupiedSeatCount(state);
  if (state.phase.kind === 'lobby') {
    const canStart = occupiedSeatCount === state.config.numberOfPlayers;
    const startDisabledReason = canStart
      ? null
      : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
    const submitStart = (actionKey: string) =>
      input.submit('开始游戏', { type: 'decrypto.game.begin' }, { actionKey });
    const startAction = buildStartGameAction({
      confirmation: { title: HOST_FLOW_CONFIRM.startTitle, body: '将开始本局对局' },
      submit: submitStart,
      isEnabled: canStart,
      disabledReason: startDisabledReason,
    });
    return {
      task: hostActionTask(HOST_ACTION_KEYS.startGame),
      pendingActionKeys: [HOST_ACTION_KEYS.startGame],
      actions: [startAction, ...roomActions, ...tools],
    };
  }
  if (state.phase.kind === 'ended') {
    return {
      // 结束页房主只剩「重新开始」（available，次键）；复盘是所有人查阅栏里的查阅键，不是房主任务（docs/room-action-zone-design.md A23）。
      task: hostMovesTask([{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }]),
      pendingActionKeys: [],
      actions: [buildDecryptoRestartAction(input), ...tools],
    };
  }
  // 局中房主面板常驻：房间管理区始终在；此刻没有待操作。
  return {
    task: null,
    actions: [...roomActions, ...tools],
  };
}

/** Assembles the Decrypto RoomShellModel from the hook's projections. */
export function createDecryptoRoomShellModel(input: DecryptoRoomShellModelInput): RoomShellModel {
  const { state } = input;
  const seatSource = createDecryptoSeatDataSource({
    state,
    revision: input.revision,
    userId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'decrypto',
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
      // 底部按钮必须声明 audience（participant / host / anyone），壳工厂按 viewer 校验。
      message:
        state.phase.kind === 'ended'
          ? buildEndedWaitingMessage({ isEnded: true, viewer: input.viewer })
          : buildLobbyHostStartMessage({ isLobby: input.isLobby, viewer: input.viewer }),
      progress: null,
      // 本局复盘对所有人（房主在内）住查阅栏的复盘位。
      actions:
        state.phase.kind === 'ended'
          ? [
              buildRequiredReviewButton(input.review, {
                gameType: 'decrypto',
                phase: state.phase.kind,
              }),
            ]
          : [],
      group: null,
    },
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.releaseBot,
      gameName: 'Decrypto',
    }),
  });
}
