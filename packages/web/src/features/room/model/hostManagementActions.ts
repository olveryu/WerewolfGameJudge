/**
 * Shared host-management action builders.
 *
 * Common actions (start game, fill bots, clear seats, room config) that appear
 * in every game's host management panel. Games provide callbacks; the shared
 * builders ensure consistent labels, icons, categories, and states.
 *
 * Game-specific actions (e.g., an election advance or a manual settle)
 * stay in the game.
 */

import type { SubmitKey } from '@/components/keyPress';
import { TESTIDS } from '@/testids';

import { commandSubmitKey } from './commandSubmitKey';
import type {
  RoomActionConfirmation,
  RoomActionKind,
  RoomHostAction,
  RoomKeyPress,
} from './RoomAction';
import type { RoomHostMove, RoomHostTask } from './RoomHostManagement';

/** Restart always returns to preparation. Each game names what that transition affects. */
export function restartConfirmation(
  ended: boolean,
  options: {
    readonly keep?: string;
    readonly clear?: string;
    readonly noRecord?: boolean;
    readonly save?: boolean;
    readonly warning?: string;
    readonly subject?: string;
  },
): RoomActionConfirmation {
  return {
    title: '重新开始？',
    confirmLabel: '重新开始',
    tone: 'danger',
    subject: options.subject,
    body: ended
      ? `${options.warning ?? ''}${options.save ? '请先保存需要保留的内容。' : ''}之后可能无法查看复盘。`
      : '本局中止，回到准备。',
    facts: [
      ['清除', options.clear ?? '本局进度'],
      ['保留', options.keep ?? '座位和配置'],
      [
        '结算',
        ended
          ? options.noRecord
            ? '已结算的战绩和奖励保留。'
            : '本局已结算，奖励不会撤销。'
          : options.noRecord
            ? '不结算战绩与奖励。'
            : '不结算完成奖励。',
      ],
    ],
  };
}

/** The game's own reason a key cannot be pressed now (seats not full, not all viewed). */
interface ActionAvailability {
  readonly isEnabled?: boolean;
  readonly disabledReason?: string | null;
}

/** An open key: it opens a dialog or a page and submits nothing, so it is always pressable. */
type ActionInput = ActionAvailability & {
  /** Opens it; after the user confirms when the action declares a confirmation. */
  readonly onPress: () => void;
  readonly opensDialog?: boolean;
};

/**
 * A submit key: its press submits a room command under the builder's key, which `submit` is
 * handed as the `actionKey` (one source, `commandSubmitKey`).
 */
type CommandActionInput = ActionAvailability & {
  /** Submits with `{ actionKey }`; after the user confirms when the action declares a confirmation. */
  readonly submit: (actionKey: string) => Promise<unknown>;
};

/** A non-destructive builder lets its caller declare the confirmation, if any. */
type ConfirmableActionInput = CommandActionInput & {
  readonly confirmation?: RoomActionConfirmation;
};

function buildAction(
  key: string,
  label: string,
  icon: RoomHostAction['icon'],
  kind: RoomActionKind,
  testID: string | undefined,
  input: ActionInput | CommandActionInput,
): RoomHostAction {
  const press: RoomKeyPress =
    input.isEnabled === false
      ? { kind: 'blocked', reason: input.disabledReason ?? null }
      : 'submit' in input
        ? { kind: 'submit', submit: commandSubmitKey(key, label, input.submit) }
        : { kind: 'open', onPress: input.onPress };
  return {
    key,
    label,
    icon,
    ...kind,
    ...(testID === undefined ? {} : { testID }),
    ...('opensDialog' in input && input.opensDialog === true ? { opensDialog: true } : {}),
    press,
  };
}

function hostKind(input: ConfirmableActionInput): RoomActionKind {
  return input.confirmation === undefined
    ? { category: 'host' }
    : { category: 'host', confirmation: input.confirmation };
}

/** Descriptor for a host action assembled outside the shared builders (game-specific flow actions). */
export type RoomHostActionDescriptor = RoomActionKind & {
  readonly drawing?: RoomHostAction['drawing'];
  readonly key: string;
  readonly label: string;
  readonly icon: RoomHostAction['icon'];
  readonly testID?: string;
};

/** A game-specific open key: it opens a dialog or a panel and submits nothing. */
export function buildEnabledHostAction(
  descriptor: RoomHostActionDescriptor,
  onPress: () => void,
): RoomHostAction {
  return { ...descriptor, press: { kind: 'open', onPress } };
}

/**
 * A game-specific submit key: `submit` is handed `descriptor.key` as the `actionKey` it submits
 * with (one source, so the room's flight always names this action).
 */
export function buildCommandHostAction(
  descriptor: RoomHostActionDescriptor,
  submit: (actionKey: string) => Promise<unknown>,
  options: { readonly ask?: SubmitKey['ask'] } = {},
): RoomHostAction {
  return {
    ...descriptor,
    press: {
      kind: 'submit',
      submit: commandSubmitKey(descriptor.key, descriptor.label, submit, options),
    },
  };
}

/**
 * How a host key presses when that changes with the round: it opens a panel or a dialog
 * (`open`), or it submits a room command under the key's own action key (`submit`) — e.g. 昨夜信息,
 * whose reading is what confirms it until it has been read: its `ask` shows the info, and its
 * 知道了 runs the command (`SubmitKey.ask`). The game declares which.
 */
export type RoomHostPress =
  | { readonly kind: 'open'; readonly onPress: () => void }
  | {
      readonly kind: 'submit';
      readonly submit: (actionKey: string) => Promise<unknown>;
      readonly ask?: SubmitKey['ask'];
    };

/** Bind a descriptor to its declared press. */
export function buildHostPressAction(
  descriptor: RoomHostActionDescriptor,
  press: RoomHostPress,
): RoomHostAction {
  switch (press.kind) {
    case 'open':
      return buildEnabledHostAction(descriptor, press.onPress);
    case 'submit':
      return buildCommandHostAction(descriptor, press.submit, press);
  }
}

/**
 * "开始游戏" — every game has it. The label is chassis vocabulary: no per-game override. A game
 * whose host chooses something for the round as it starts opens that choice (`onPress`), whose own
 * confirm key then starts the game; every other game asks its confirmation and submits.
 */
export function buildStartGameAction(input: ConfirmableActionInput | ActionInput): RoomHostAction {
  return buildAction(
    'start-game',
    '开始游戏',
    'play-outline',
    'submit' in input ? hostKind(input) : { category: 'host' },
    TESTIDS.startGameButton,
    input,
  );
}

/** "分配角色" — the deal step: seats are full, roles/words get dealt. */
export function buildAssignRolesAction(input: ConfirmableActionInput): RoomHostAction {
  return buildAction(
    'assign-roles',
    '分配角色',
    'layers-outline',
    hostKind(input),
    TESTIDS.assignRolesButton,
    input,
  );
}

/**
 * Reset the current round to preparation without starting another round. The caller says what
 * the reset is where it stands: mid-round it aborts the round (`danger`, the red entry); once the
 * round has ended it is the next step (`host`), not a destructive one.
 */
export function buildResetToLobbyAction(
  input: CommandActionInput & {
    readonly confirmation: RoomActionConfirmation;
    readonly category: 'danger' | 'host';
  },
): RoomHostAction {
  return {
    ...buildAction(
      'restart',
      '重新开始',
      'refresh-outline',
      { category: input.category, confirmation: input.confirmation },
      TESTIDS.restartButton,
      input,
    ),
    stageMenuRole: 'abort',
  };
}

/**
 * End the acting player's turn for them, from the stage menu. The confirmation names the player
 * and its `subject` the turn, so the question closes once that turn is over.
 */
export function buildSkipTurnAction(
  input: CommandActionInput & {
    readonly confirmation: RoomActionConfirmation & { readonly subject: string };
  },
): RoomHostAction {
  return {
    ...buildAction(
      HOST_ACTION_KEYS.skipTurn,
      '跳过本回合',
      'play-forward-outline',
      { category: 'host', confirmation: input.confirmation },
      TESTIDS.skipTurnButton,
      input,
    ),
    stageMenuRole: 'skipTurn',
  };
}

/**
 * Host-flow confirm copy that is chassis-level: titles are one
 * vocabulary platform-wide, and the isomorphic bodies are built from
 * one sentence pattern with the game's own nouns injected. Bodies
 * that carry game content (what gets redealt, what is preserved)
 * stay with the game.
 */
export const HOST_FLOW_CONFIRM = {
  assignTitle: '分配角色？',
  startTitle: '开始游戏？',
} as const;

/** "全员已查看{身份|词卡}，…" — the viewing-complete confirm body pattern. */
export function allViewedConfirmBody(viewedNoun: string, outcome: string): string {
  return `全员已查看${viewedNoun}，${outcome}`;
}

/** The one seat-shortage disabled reason, shared by every assign/start gate. */
export function seatShortageReason(totalSeats: number, occupiedSeats: number): string {
  return `座位尚未坐满（还差 ${totalSeats - occupiedSeats} 人）`;
}

/** The one viewing-progress disabled reason (count form), shared by every begin gate. */
export function viewedProgressReason(
  viewedCount: number,
  totalSeats: number,
  viewedNoun: string,
): string {
  return `${viewedCount}/${totalSeats} 位玩家已查看${viewedNoun}，等待剩余玩家`;
}

export interface ViewingProgress {
  readonly viewedCount: number;
  readonly totalSeats: number;
}

/**
 * The one client projection of Identity Viewing Protocol progress:
 * an adapter supplies its game's participants and its own viewed-seat
 * record; the counts every begin gate consumes come from here — never
 * from a per-game hand-rolled filter, and never from a raw record
 * length (a stale record for a seat outside the participant set must
 * not open the gate).
 */
export function projectViewingProgress(
  participants: readonly { readonly seat: number }[],
  viewedSeats: readonly number[],
): ViewingProgress {
  return {
    totalSeats: participants.length,
    viewedCount: participants.filter((participant) => viewedSeats.includes(participant.seat))
      .length,
  };
}

/**
 * Whether every participant seat has viewed, as the engine checkpoint (haveAllViewed) decides it:
 * an empty participant set is never complete. The begin gate and the host's waiting line read it.
 */
function isViewingComplete(progress: ViewingProgress): boolean {
  return progress.totalSeats > 0 && progress.viewedCount >= progress.totalSeats;
}

/** Before confirmation the board leads with the typed tally instead of a sentence. */
export function buildOwnViewingMessage(
  progress: ViewingProgress,
  viewer: { readonly hasViewed: boolean; readonly isHost: boolean },
): string | null {
  if (!viewer.hasViewed) return null;
  if (!isViewingComplete(progress))
    return `还差 ${progress.totalSeats - progress.viewedCount} 人查看`;
  return viewer.isHost ? '全员已查看' : '等待房主开始';
}

/** Host guidance outside personal viewing (seatless, takeover or judge). */
export function buildViewingHostWaitMessage(
  progress: ViewingProgress,
  viewedNoun: string,
): string | null {
  return isViewingComplete(progress) ? null : `等待全员查看${viewedNoun}`;
}

export interface ViewingBeginGateInput extends ViewingProgress {
  /** The game's own not-all-viewed copy (content; the gate math is not). */
  readonly notViewedCopy: string;
}

export interface ViewingBeginGate {
  readonly allViewed: boolean;
  readonly isEnabled: boolean;
  readonly disabledReason: string | null;
}

/**
 * The one client begin gate for the viewing phase, mirroring the
 * engine checkpoint (haveAllViewed over the participant set): play
 * opens only once every participant seat holds a viewed record. An
 * empty participant set never opens the gate.
 */
export function createViewingBeginGate(input: ViewingBeginGateInput): ViewingBeginGate {
  const allViewed = isViewingComplete(input);
  return {
    allViewed,
    isEnabled: allViewed,
    disabledReason: allViewed ? null : input.notViewedCopy,
  };
}

/** "填充机器人" — secondary action for filling empty seats with bots; asks first. */
export function buildFillBotsAction(input: CommandActionInput): RoomHostAction {
  return buildAction(
    'fill-bots',
    '填充机器人',
    'people-outline',
    {
      category: 'host',
      confirmation: { title: '填充机器人？', body: '机器人会补满当前所有空位。' },
    },
    TESTIDS.roomFillBotsButton,
    input,
  );
}

/**
 * "标记机器人已查看" — the host scaffold action of the Identity
 * Viewing Protocol: fills every unviewed bot seat's view record so
 * the begin checkpoint can pass. Every identity game shows it with
 * this exact descriptor and confirmation, naming what is viewed;
 * engines never mark bot seats themselves.
 */
export function buildMarkBotsViewedAction(
  input: CommandActionInput & {
    /** What the bots have not viewed: 身份, or 词卡 for a word game. */
    readonly viewedNoun: string;
  },
): RoomHostAction {
  return buildAction(
    'mark-bots-viewed',
    '标记机器人已查看',
    'eye-outline',
    {
      category: 'host',
      confirmation: {
        title: '标记机器人已查看？',
        body: `将标记所有未查看${input.viewedNoun}的机器人。`,
      },
    },
    TESTIDS.roomMarkBotsViewedButton,
    input,
  );
}

/** "清空座位" — danger action for clearing all seats; its confirmation is part of the action. */
export function buildClearSeatsAction(input: CommandActionInput): RoomHostAction {
  return buildAction(
    'clear-seats',
    '清空座位',
    'trash-outline',
    {
      category: 'danger',
      confirmation: {
        title: '清空座位？',
        body: '所有玩家会离开座位，机器人填充也会关闭。',
        tone: 'danger',
      },
    },
    TESTIDS.roomClearSeatsButton,
    input,
  );
}

/** "房间设置" — secondary action for opening room settings. */
export function buildRoomConfigAction(input: ActionInput): RoomHostAction {
  return buildAction(
    'configure-game',
    '房间设置',
    'options-outline',
    { category: 'resource' },
    TESTIDS.roomSettingsButton,
    { ...input, opensDialog: true },
  );
}

/** "音乐设置" — tools-section entry; each game decides when it is offered. */
export function buildMusicSettingsAction(input: ActionInput): RoomHostAction {
  return buildAction(
    HOST_ACTION_KEYS.musicSettings,
    '音乐设置',
    'musical-notes-outline',
    { category: 'resource' },
    TESTIDS.roomMusicSettingsButton,
    { ...input, opensDialog: true },
  );
}

/** Canonical sheet keys referenced by host tasks across games. */
export const HOST_ACTION_KEYS = {
  startGame: 'start-game',
  assignRoles: 'assign-roles',
  restart: 'restart',
  skipTurn: 'skip-turn',
  fillBots: 'fill-bots',
  markBotsViewed: 'mark-bots-viewed',
  clearSeats: 'clear-seats',
  configureGame: 'configure-game',
  musicSettings: 'music-settings',
  review: 'review',
} as const;

interface HostTaskExtras {
  readonly note?: string;
}

/** The one declared host task: do the referenced sheet action, the one move the game waits for. */
export function hostActionTask(actionKey: string, extras: HostTaskExtras = {}): RoomHostTask {
  return hostMovesTask([{ actionKey, standing: 'awaited' }], extras);
}

/** The moves the host may take now, each weighted by its own standing (at most one awaited). */
export function hostMovesTask(
  moves: readonly [RoomHostMove, ...RoomHostMove[]],
  extras: HostTaskExtras = {},
): RoomHostTask {
  return { kind: 'moves', moves, ...extras };
}

/** Waiting on others or following a board instruction, with an optional escape action. */
export function hostMessageTask(
  text: string,
  extras: HostTaskExtras & { readonly escapeActionKey?: string } = {},
): RoomHostTask {
  return { kind: 'message', text, ...extras };
}
