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

import { TESTIDS } from '@/testids';

import {
  resolveCommandActionState,
  type RoomActionConfirmation,
  type RoomActionKind,
  type RoomActionState,
  type RoomHostAction,
  viewActionState,
} from './RoomAction';
import type { RoomHostMove, RoomHostTask, RoomHostTaskStep } from './RoomHostManagement';

/**
 * The room's one command in flight (`useRoomCommandSubmission`), which every command key reads:
 * the key whose `actionKey` it is shows busy, the others are blocked (docs/DESIGN.md「按键」).
 */
export interface RoomCommandFlight {
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
}

/** A key that only opens a dialog or a page; it submits nothing, so no flight holds it. */
interface ActionInput {
  /** Runs the action; after the user confirms when the action declares a confirmation. */
  readonly onPress: () => void;
  readonly isEnabled?: boolean;
  readonly disabledReason?: string | null;
  readonly opensDialog?: boolean;
}

/**
 * A key that submits a room command under its own key: `onPress` is handed the builder's key as
 * the `actionKey` it submits with (one source), and `flight` is the room's submission.
 */
type CommandActionInput = Omit<ActionInput, 'onPress'> & {
  /** Submits with `{ actionKey }`; after the user confirms when the action declares a confirmation. */
  readonly onPress: (actionKey: string) => void;
  readonly flight: RoomCommandFlight;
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
  const blocked: RoomActionState | null =
    input.isEnabled === false ? { kind: 'blocked', reason: input.disabledReason ?? null } : null;
  // A command key hands its own key to `onPress` through the flight (resolveCommandActionState).
  const state: RoomActionState =
    'flight' in input
      ? resolveCommandActionState({
          key,
          ...input.flight,
          whenIdle: blocked ?? { kind: 'ready', onPress: input.onPress },
        })
      : (blocked ?? viewActionState(input.onPress));
  return {
    key,
    label,
    icon,
    ...kind,
    ...(testID === undefined ? {} : { testID }),
    ...(input.opensDialog === true ? { opensDialog: true } : {}),
    state,
  };
}

function hostKind(input: ConfirmableActionInput): RoomActionKind {
  return input.confirmation === undefined
    ? { category: 'host' }
    : { category: 'host', confirmation: input.confirmation };
}

/** Descriptor for a host action assembled outside the shared builders (game-specific flow actions). */
export type RoomHostActionDescriptor = RoomActionKind & {
  readonly key: string;
  readonly label: string;
  readonly icon: RoomHostAction['icon'];
  readonly testID?: string;
};

/** Bind a descriptor to its press handler as an enabled action. */
export function buildEnabledHostAction(
  descriptor: RoomHostActionDescriptor,
  onPress: () => void,
): RoomHostAction {
  return { ...descriptor, state: viewActionState(onPress) };
}

/**
 * A game-specific command action: `onPress` is handed `descriptor.key` as the `actionKey` it
 * submits with (one source, so the submission always names this action), and the room's flight
 * decides whether it is busy (its own command), blocked (another) or ready.
 */
export function buildCommandHostAction(
  descriptor: RoomHostActionDescriptor,
  flight: RoomCommandFlight,
  onPress: (actionKey: string) => void,
): RoomHostAction {
  return {
    ...descriptor,
    state: resolveCommandActionState({
      key: descriptor.key,
      ...flight,
      whenIdle: { kind: 'ready', onPress },
    }),
  };
}

/**
 * How a host key presses when that changes with the round: a plain view (it only opens a panel or
 * a dialog), or a room command submitted under the key's own action key — e.g. 昨夜信息, whose
 * reading is what confirms it until it has been read. The game declares which; the key's state
 * follows from `buildHostPressAction` alone.
 */
export type RoomHostPress =
  | { readonly kind: 'view'; readonly onPress: () => void }
  | {
      readonly kind: 'command';
      readonly flight: RoomCommandFlight;
      readonly onPress: (actionKey: string) => void;
    };

/** Bind a descriptor to its declared press: a view is ready; a command reads the room's flight. */
export function buildHostPressAction(
  descriptor: RoomHostActionDescriptor,
  press: RoomHostPress,
): RoomHostAction {
  switch (press.kind) {
    case 'view':
      return buildEnabledHostAction(descriptor, press.onPress);
    case 'command':
      return buildCommandHostAction(descriptor, press.flight, press.onPress);
  }
}

/** "开始游戏" — every game has it. The label is chassis vocabulary: no per-game override. */
export function buildStartGameAction(input: ConfirmableActionInput): RoomHostAction {
  return buildAction(
    'start-game',
    '开始游戏',
    'play-outline',
    hostKind(input),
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
 * Host-flow confirm copy that is chassis-level: titles are one
 * vocabulary platform-wide, and the isomorphic bodies are built from
 * one sentence pattern with the game's own nouns injected. Bodies
 * that carry game content (what gets redealt, what is preserved)
 * stay with the game.
 */
export const HOST_FLOW_CONFIRM = {
  assignTitle: '分配角色？',
  startTitle: '开始游戏？',
  abortTitle: '中止本局？',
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
  const allViewed = input.totalSeats > 0 && input.viewedCount >= input.totalSeats;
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
  fillBots: 'fill-bots',
  markBotsViewed: 'mark-bots-viewed',
  clearSeats: 'clear-seats',
  configureGame: 'configure-game',
  musicSettings: 'music-settings',
  review: 'review',
} as const;

interface HostTaskExtras {
  readonly steps?: readonly RoomHostTaskStep[];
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
