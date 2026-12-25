/**
 * command-frames — the room command traffic of every page, and the single way a test waits for
 * the server to decide one of its commands.
 *
 * The client sends every room command as a COMMAND frame on the room WebSocket and receives its
 * decision as a COMMAND_RESULT frame with the same commandId. The outbox sends a command only
 * while the link is live and sends it again, under the same commandId, when its socket closed
 * before the answer; a send with no final answer within the client timeout is abandoned
 * (`commandTransport.ts`), after which only a durable command is replayed, on the outbox ladder,
 * until the server decides it (`CommandOutbox.ts`). The server answers every send of one
 * commandId with the same decision.
 *
 * Every page gets one observation from a fixture factory before its first navigation
 * (`installCommandFrames`): Playwright only reports WebSockets created after the listener is
 * registered, and the room socket is created on room entry.
 */
import {
  DRAWGUESS_GAME_TYPE_ID,
  parseGameType,
} from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { KEEPALIVE_REQUEST } from '@game-judge/game-engine/platform/realtime/keepalive';
import {
  type CommandResultFrame,
  parseClientFrame,
  parseIncrementalFrame,
  parseServerFrame,
  type RevisionReceipt,
} from '@game-judge/game-engine/platform/realtime/protocol';
import {
  type ElementHandle,
  expect,
  type Locator,
  type Page,
  test,
  type WebSocket,
  type WebSocketRoute,
} from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  AUDIO_ACK_EMIT_MS,
  CLIENT_COMMAND_TIMEOUT_MS,
  durableCommitMs,
  POLL_INTERVAL_MS,
  RECONNECT_TIMEOUT_MS,
  replayStepMs,
  UI_SETTLE_MS,
} from './budgets';

// ─── Frames ─────────────────────────────────────────────────────────────────

export interface ObservedCommand {
  readonly seq: number;
  /** The room socket that carried the frame (`SocketEvent.socketId`). */
  readonly socketId: number;
  readonly commandId: string;
  readonly commandType: string;
  readonly command: unknown;
  readonly atMs: number;
}

type ObservedState = BaseGameState<string> & Readonly<Record<string, unknown>>;
type ResultFrame = CommandResultFrame<ObservedState> | RevisionReceipt;
interface SocketRoom {
  readonly roomCode: string | null;
  readonly roomId: string | null;
}

export type ObservedCommandResult = ResultFrame & {
  readonly seq: number;
  readonly socketId: number;
  /** The latest matching send on this socket, never a future replay. */
  readonly sendSeq: number | null;
  readonly atMs: number;
};

type FinalResult = Extract<ObservedCommandResult, { outcome: 'decided' | 'committed' }>;
type NonFinalResult = Exclude<ObservedCommandResult, FinalResult>;

function isFinal(frame: ObservedCommandResult): frame is FinalResult {
  return frame.outcome === 'decided' || frame.outcome === 'committed';
}

function committedGame(frame: ResultFrame): string | null {
  if (frame.outcome === 'committed') return frame.gameType;
  return frame.outcome === 'decided' && frame.result.kind === 'committed'
    ? frame.result.snapshot.gameType
    : null;
}

/**
 * A room socket's opening or close. Each socket gets its own id, in creation order: the product
 * closes the active socket before it creates the next (`SocketChannel.ts` `open` →
 * `closeActive`), but the old socket's close event can arrive after the new socket's opening.
 */
interface SocketEvent {
  readonly seq: number;
  readonly socketId: number;
  readonly kind: 'open' | 'close';
  readonly atMs: number;
}

/** A position in one page's frame log; frames after it are newer than the mark. */
export interface FrameMark {
  readonly seq: number;
}

/** Matches a command by its type, or by its type and payload. */
export type CommandMatcher = string | ((commandType: string, command: unknown) => boolean);

/** Any `<game>.audio.ack`: the host page sends it after a narration batch has played. */
export const isAudioAck: CommandMatcher = (commandType) => commandType.endsWith('.audio.ack');

/** Any `<game>.role.viewed`: the first 知道了 on the identity card. */
export const isRoleViewed: CommandMatcher = (commandType) => commandType.endsWith('.role.viewed');

/** `<game>.roles.assign` for any game that deals roles. */
export const isRolesAssign: CommandMatcher = (commandType) => commandType.endsWith('.roles.assign');

/** `<game>.game.begin` for any game. */
export const isGameBegin: CommandMatcher = (commandType) => commandType.endsWith('.game.begin');

/** `<game>.config.update` for any game (each module's `buildUpdateCommand`). */
export const isConfigUpdate: CommandMatcher = (commandType) =>
  commandType.endsWith('.config.update');

/** `<game>.game.restart` for any game. */
export const isGameRestart: CommandMatcher = (commandType) => commandType.endsWith('.game.restart');

function matcherLabel(match: CommandMatcher): string {
  return typeof match === 'string' ? match : match.name === '' ? '<predicate>' : match.name;
}

function matches(match: CommandMatcher, frame: ObservedCommand): boolean {
  return typeof match === 'string'
    ? frame.commandType === match
    : match(frame.commandType, frame.command);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The command type of a parsed COMMAND frame; the server validates the rest of the payload. */
function commandTypeOf(command: unknown): string {
  if (!isRecord(command) || typeof command.type !== 'string') {
    throw new Error(`COMMAND frame carries no command type: ${JSON.stringify(command)}`);
  }
  return command.type;
}

/** A sent text frame as a COMMAND, null for keepalive and SYNC; throws on a malformed frame. */
function parseSentCommand(
  payload: string | Buffer,
): Omit<ObservedCommand, 'seq' | 'socketId' | 'atMs'> | null {
  if (typeof payload !== 'string') throw new Error('The room socket sent a binary frame');
  if (payload === KEEPALIVE_REQUEST) return null;
  const frame = parseClientFrame(JSON.parse(payload));
  if (frame.type !== 'COMMAND') return null;
  return {
    commandId: frame.commandId,
    commandType: commandTypeOf(frame.command),
    command: frame.command,
  };
}

/**
 * Use the wire parsers for both delivery modes. For a full snapshot the observer checks room
 * identity, not game rules; only narration reads a field from the actual state.
 */
function parseReceivedResult(payload: string | Buffer, room: SocketRoom): ResultFrame | null {
  if (typeof payload !== 'string') throw new Error('The room socket received a binary frame');
  if (!payload.startsWith('{')) return null;
  const value: unknown = JSON.parse(payload);
  if (!isRecord(value) || value.type !== 'COMMAND_RESULT') return null;
  if (value.outcome === 'committed') {
    const { roomId } = room;
    if (!roomId) throw new Error('Revision receipt on a socket without roomId');
    const receipt = parseIncrementalFrame(value, roomId, DRAWGUESS_GAME_TYPE_ID);
    if (receipt?.type !== 'COMMAND_RESULT') throw new Error('Expected a revision receipt');
    return receipt;
  }
  const frame = parseServerFrame<ObservedState>(value, {
    get gameType() {
      const snapshot = isRecord(value.result) ? value.result.snapshot : undefined;
      if (!isRecord(snapshot)) throw new Error('Expected a command snapshot');
      return parseGameType(snapshot.gameType);
    },
    parse(state) {
      if (
        !isRecord(state) ||
        typeof state.roomCode !== 'string' ||
        state.roomCode !== room.roomCode ||
        typeof state.hostUserId !== 'string' ||
        !state.hostUserId
      ) {
        throw new Error('Invalid command snapshot room identity');
      }
      return {
        ...state,
        gameType: parseGameType(state.gameType),
        roomCode: state.roomCode,
        hostUserId: state.hostUserId,
      };
    },
  });
  if (frame.type !== 'COMMAND_RESULT') throw new Error('Expected a command result');
  if (frame.outcome === 'decided' && frame.result.commandId !== frame.commandId) {
    throw new Error('RoomCommandResult commandId mismatch');
  }
  return frame;
}

type Decision =
  | { readonly isSuccess: false; readonly text: string }
  | {
      readonly isSuccess: true;
      readonly text: string;
      readonly revision: number;
      readonly state: ObservedState | null;
    };

/** `committed` + `success`, or a description of the decision that is not. */
function describeDecision(frame: FinalResult): Decision {
  const result = frame.outcome === 'decided' ? frame.result : frame;
  if ('kind' in result && result.kind === 'rejected') {
    return { isSuccess: false, text: `rejected (${result.reason})` };
  }
  const decision = 'decision' in result ? result.decision : result.outcome;
  if (decision.kind === 'domainRejected') {
    return { isSuccess: false, text: `committed domainRejected (${decision.reason})` };
  }
  return {
    isSuccess: true,
    text: 'committed success',
    revision: 'snapshot' in result ? result.snapshot.revision : result.revision,
    state: 'snapshot' in result ? result.snapshot.state : null,
  };
}

// ─── Observation ────────────────────────────────────────────────────────────

interface CommandTiming {
  count: number;
  replays: number;
  decisionMs: number[];
}

interface ObservationInternals {
  readonly sent: ObservedCommand[];
  readonly received: ObservedCommandResult[];
  readonly sockets: SocketEvent[];
  /** Resolves on the next frame or socket event, or after `timeoutMs`. */
  nextChange(timeoutMs: number): Promise<void>;
  /** Throws the first protocol violation seen on the socket. */
  assertHealthy(): void;
}

export interface CommandFrameObservation {
  readonly label: string;
  /** COMMAND frames the page sent, in order. */
  commands(): readonly ObservedCommand[];
  /** COMMAND_RESULT frames the page received, in order. */
  results(): readonly ObservedCommandResult[];
  /** The current end of the log. */
  mark(): FrameMark;
  /**
   * The next COMMAND frame after `since` that matches and was not claimed by an earlier wait,
   * or an error naming the budget. Claims the frame's commandId.
   */
  waitForCommand(
    match: CommandMatcher,
    since: FrameMark,
    timeoutMs: number,
  ): Promise<ObservedCommand>;
  /** The last `limit` frames and socket events, without snapshot content, for diagnostics. */
  recent(limit: number): readonly unknown[];
  /** Per command type: count, replays and decision times, for the timing attachment. */
  timings(): Readonly<Record<string, CommandTiming>>;
  readonly internal: ObservationInternals;
}

/** Keep room identity only, never the socket's access token. */
function socketRoom(url: string): SocketRoom | null {
  const { pathname, searchParams } = new URL(url);
  if (!pathname.endsWith('/ws')) return null;
  return { roomCode: searchParams.get('roomCode'), roomId: searchParams.get('roomId') };
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function createObservation(page: Page, label: string): CommandFrameObservation {
  const sent: ObservedCommand[] = [];
  const latestSend = new Map<string, ObservedCommand>();
  const received: ObservedCommandResult[] = [];
  const sockets: SocketEvent[] = [];
  const claimed = new Set<string>();
  const protocolErrors: Error[] = [];
  let seq = 0;
  let socketCount = 0;
  let listeners: (() => void)[] = [];

  const changed = (): void => {
    const pending = listeners;
    listeners = [];
    for (const listener of pending) listener();
  };
  // Parse failures are recorded, not thrown: these run inside Playwright event callbacks, so
  // every wait and the failure report rethrow the first one instead.
  const recordSent = (socketId: number, payload: string | Buffer): void => {
    try {
      const frame = parseSentCommand(payload);
      if (frame === null) return;
      seq += 1;
      const command = { ...frame, seq, socketId, atMs: Date.now() };
      sent.push(command);
      latestSend.set(command.commandId, command);
    } catch (error) {
      protocolErrors.push(toError(error));
    }
    changed();
  };
  const recordReceived = (socketId: number, room: SocketRoom, payload: string | Buffer): void => {
    if (socketId !== socketCount) return;
    try {
      const frame = parseReceivedResult(payload, room);
      if (frame === null) return;
      const send = latestSend.get(frame.commandId);
      const game = committedGame(frame);
      if (
        send?.socketId === socketId &&
        game !== null &&
        !send.commandType.startsWith('room.') &&
        !send.commandType.startsWith(`${game}.`)
      ) {
        throw new Error(`Receipt game does not match ${send.commandType}`);
      }
      seq += 1;
      const sendSeq = send?.socketId === socketId ? send.seq : null;
      const result = { ...frame, seq, socketId, sendSeq, atMs: Date.now() };
      received.push(result);
      if (!isFinal(result)) latestSend.delete(frame.commandId);
    } catch (error) {
      protocolErrors.push(toError(error));
    }
    changed();
  };
  page.on('websocket', (socket: WebSocket) => {
    const room = socketRoom(socket.url());
    if (!room) return;
    socketCount += 1;
    const socketId = socketCount;
    seq += 1;
    sockets.push({ seq, socketId, kind: 'open', atMs: Date.now() });
    socket.on('framesent', ({ payload }) => recordSent(socketId, payload));
    socket.on('framereceived', ({ payload }) => recordReceived(socketId, room, payload));
    socket.on('close', () => {
      seq += 1;
      sockets.push({ seq, socketId, kind: 'close', atMs: Date.now() });
      changed();
    });
    changed();
  });

  const internal: ObservationInternals = {
    sent,
    received,
    sockets,
    nextChange: (timeoutMs) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, timeoutMs));
        listeners.push(() => {
          clearTimeout(timer);
          resolve();
        });
      }),
    assertHealthy: () => {
      const [first] = protocolErrors;
      if (first !== undefined) {
        throw new Error(`[${label}] room socket protocol violation: ${first.message}`, {
          cause: first,
        });
      }
    },
  };

  const observation: CommandFrameObservation = {
    label,
    commands: () => sent,
    results: () => received,
    mark: () => ({ seq }),
    async waitForCommand(match, since, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        internal.assertHealthy();
        const frame = sent.find(
          (candidate) =>
            candidate.seq > since.seq &&
            !claimed.has(candidate.commandId) &&
            matches(match, candidate),
        );
        if (frame !== undefined) {
          claimed.add(frame.commandId);
          return frame;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(
            `[${label}] no COMMAND frame matching ${matcherLabel(match)} within ${timeoutMs}ms`,
          );
        }
        await internal.nextChange(remaining);
      }
    },
    recent(limit) {
      const events = [
        ...sent.map((frame) => ({
          seq: frame.seq,
          atMs: frame.atMs,
          socketId: frame.socketId,
          frame: 'COMMAND',
          commandId: frame.commandId,
          commandType: frame.commandType,
          audioBatchId: isRecord(frame.command) ? frame.command.audioBatchId : undefined,
        })),
        ...received.map((frame) => ({
          seq: frame.seq,
          atMs: frame.atMs,
          frame: 'COMMAND_RESULT',
          socketId: frame.socketId,
          commandId: frame.commandId,
          outcome: frame.outcome,
          revision: frame.outcome === 'committed' ? frame.revision : undefined,
          decision: isFinal(frame) ? describeDecision(frame).text : undefined,
        })),
        ...sockets.map((event) => ({
          seq: event.seq,
          atMs: event.atMs,
          socketId: event.socketId,
          socket: event.kind,
        })),
      ];
      return events.sort((a, b) => a.seq - b.seq).slice(-limit);
    },
    timings() {
      const summary: Record<string, CommandTiming> = {};
      const firstSend = new Map<string, ObservedCommand>();
      for (const frame of sent) {
        const entry = (summary[frame.commandType] ??= { count: 0, replays: 0, decisionMs: [] });
        if (firstSend.has(frame.commandId)) {
          entry.replays += 1;
        } else {
          firstSend.set(frame.commandId, frame);
          entry.count += 1;
        }
      }
      const decided = new Set<string>();
      for (const result of received) {
        const first = firstSend.get(result.commandId);
        if (
          !isFinal(result) ||
          first === undefined ||
          result.sendSeq === null ||
          decided.has(result.commandId)
        ) {
          continue;
        }
        decided.add(result.commandId);
        summary[first.commandType]?.decisionMs.push(result.atMs - first.atMs);
      }
      return summary;
    },
    internal,
  };
  return observation;
}

function formatRecent(observation: CommandFrameObservation): string {
  const lines = observation.recent(10).map((event) => `  ${JSON.stringify(event)}`);
  return `recent frames of ${observation.label}:\n${lines.join('\n')}`;
}

// ─── Registry ───────────────────────────────────────────────────────────────

const observations = new WeakMap<Page, CommandFrameObservation>();
const observationsByTest = new Map<string, CommandFrameObservation[]>();

/**
 * Give `page` its command-frame observation and register it with the running test. Only fixture
 * factories call this, before the page's first navigation.
 *
 * @throws {Error} When the page already has one
 */
export function installCommandFrames(page: Page, label: string): CommandFrameObservation {
  if (observations.has(page)) throw new Error(`Command frames already installed on ${label}`);
  const observation = createObservation(page, label);
  observations.set(page, observation);
  const { testId } = test.info();
  const registered = observationsByTest.get(testId) ?? [];
  registered.push(observation);
  observationsByTest.set(testId, registered);
  return observation;
}

/**
 * The page's observation.
 *
 * @throws {Error} When the page was not created by a fixture factory (`e2e/fixtures/`)
 */
export function commandFramesOf(page: Page): CommandFrameObservation {
  const observation = observations.get(page);
  if (observation === undefined) {
    throw new Error(
      'This page has no command-frame observation: create it through a fixture factory in ' +
        'e2e/fixtures/app.fixture.ts, which installs one before the first navigation',
    );
  }
  return observation;
}

/** The observations the test registered, removed from the registry. */
export function takeTestObservations(testId: string): readonly CommandFrameObservation[] {
  const registered = observationsByTest.get(testId) ?? [];
  observationsByTest.delete(testId);
  return registered;
}

// ─── awaitCommit ────────────────────────────────────────────────────────────

export interface CommitReceipt {
  readonly commandType: string;
  readonly commandId: string;
  /** COMMAND frames sent under this commandId; more than one means the outbox replayed it. */
  readonly attempts: number;
  /** First send to the final answer. */
  readonly elapsedMs: number;
  /** The log position after this receipt, for the next `since`. */
  readonly next: FrameMark;
  readonly revision: number;
  /** Null for a revision receipt: the following UI assertion still verifies the applied state. */
  readonly state: Readonly<Record<string, unknown>> | null;
  /** Failure message for the UI assertion that follows the receipt. */
  uiMessage(what: string): string;
}

/** A command the page sends on its own, with no press (only the host's audio ack today). */
export interface AutoEmitted {
  readonly since: FrameMark;
  /** A named constant from `budgets.ts`. */
  readonly emitBudgetMs: number;
}

type PressTarget = Locator | ElementHandle;

function isPressTarget(trigger: PressTarget | AutoEmitted): trigger is PressTarget {
  return !('emitBudgetMs' in trigger);
}

/** Whether the connection banner is up: the product shows it whenever the link is not live. */
async function isBannerVisible(page: Page): Promise<boolean> {
  return page.getByTestId(TESTIDS.connectionStatusContainer).isVisible();
}

class CommitFailure extends Error {
  constructor(
    observation: CommandFrameObservation,
    reason: string,
    detail: Readonly<Record<string, unknown>>,
  ) {
    super(
      `[${observation.label}] ${reason}\n${JSON.stringify(detail)}\n${formatRecent(observation)}`,
    );
    this.name = 'CommitFailure';
  }
}

/**
 * Whether the newest room socket is open: it was created and its own close has not arrived (none
 * created: no socket). The product closes the active socket before it creates the next one
 * (`SocketChannel.ts` `open` → `closeActive`), so an older socket never carries the link again,
 * and its close may still arrive after the newer socket opened.
 */
function isSocketOpen(observation: CommandFrameObservation): boolean {
  const { sockets } = observation.internal;
  const newest = sockets.findLast((event) => event.kind === 'open');
  return (
    newest !== undefined &&
    !sockets.some((event) => event.kind === 'close' && event.socketId === newest.socketId)
  );
}

/**
 * Whether the link is live: the newest room socket is open and the connection banner is gone.
 * The product only goes live again after a close on a new socket (`linkReducer.ts`
 * `openSocket`: a new `socketGeneration` per OPEN_SOCKET; `RoomLink.ts`
 * `setLiveGeneration(context.socketGeneration)` once live), the banner stays up while the new
 * socket connects and syncs (live on SYNC_RESULT), and it can render a task after a close, so the
 * banner alone reads a fresh close as live.
 */
async function isLinkLive(page: Page, observation: CommandFrameObservation): Promise<boolean> {
  return isSocketOpen(observation) && !(await isBannerVisible(page));
}

/** Wait until the link is live again, within the reconnect budget: its time, or null. */
async function waitForLive(
  page: Page,
  observation: CommandFrameObservation,
): Promise<number | null> {
  const deadline = Date.now() + RECONNECT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isLinkLive(page, observation)) return Date.now();
    await observation.internal.nextChange(POLL_INTERVAL_MS);
  }
  return null;
}

/**
 * Press `target` in one page task that first reads whether the link is live: the read and the
 * press see the same render, so a not-live link is reported as such instead of as a key that
 * sent nothing. A DOM click also reaches a key that overflows a short viewport.
 */
async function pressReadingLink(target: PressTarget): Promise<boolean> {
  // A Locator resolves to its one element (failing when it matches none or several).
  const handle =
    'elementHandles' in target ? await target.elementHandle({ timeout: UI_SETTLE_MS }) : target;
  // The DOM click below skips Playwright's actionability wait, so wait for the key to enable
  // first (a sibling key unlocks a moment after the previous receipt renders).
  await handle.waitForElementState('enabled', { timeout: UI_SETTLE_MS });
  return handle.evaluate((element, bannerTestId) => {
    const banner = document.querySelector(`[data-testid="${bannerTestId}"]`);
    const isNotLive = banner instanceof HTMLElement && banner.checkVisibility();
    if (!(element instanceof HTMLElement)) throw new Error('The press target is not an element');
    // Disabled again between the wait and this task (a race): it would send nothing and read as
    // "no command", so it is reported as what it is.
    if (element.matches(':disabled, [aria-disabled="true"]')) {
      throw new Error(
        `[FAIL-FAST] The press target is disabled: ${element.outerHTML.slice(0, 200)}`,
      );
    }
    element.click();
    return isNotLive;
  }, TESTIDS.connectionStatusContainer);
}

async function findPressedCommand(
  page: Page,
  observation: CommandFrameObservation,
  match: CommandMatcher,
  target: PressTarget,
): Promise<ObservedCommand> {
  const label = matcherLabel(match);
  const since = observation.mark();
  const pressedAtMs = Date.now();
  // A socket that closed before the banner rendered sends nothing either: the outbox holds the
  // command for the next live socket (`commandTransport.ts` `send` returns `network`).
  const wasNotLive = (await pressReadingLink(target)) || !isSocketOpen(observation);
  if (!wasNotLive) {
    try {
      return await observation.waitForCommand(match, since, UI_SETTLE_MS);
    } catch (error) {
      throw new CommitFailure(observation, 'the press sent no matching command', {
        match: label,
        budgetMs: UI_SETTLE_MS,
        cause: toError(error).message,
      });
    }
  }
  // The outbox holds the command and sends it once the link is live again.
  const recoveredAtMs = await waitForLive(page, observation);
  if (recoveredAtMs === null) {
    throw new CommitFailure(
      observation,
      'pressed while the link was not live; it did not recover',
      {
        match: label,
        budgetMs: RECONNECT_TIMEOUT_MS,
      },
    );
  }
  // The outbox sends a held command at once when the link turns live (`setLiveGeneration`); a
  // non-durable one only within its send window from the press (`COMMAND_SEND_WINDOW_MS`,
  // `#giveUp`), so `recoveredMs` tells that designed give-up from a command that went missing.
  try {
    return await observation.waitForCommand(match, since, UI_SETTLE_MS);
  } catch (error) {
    const recoveredMs = recoveredAtMs - pressedAtMs;
    throw new CommitFailure(
      observation,
      'pressed while the link was not live; no command was sent after it recovered',
      { match: label, budgetMs: UI_SETTLE_MS, recoveredMs, cause: toError(error).message },
    );
  }
}

async function findEmittedCommand(
  observation: CommandFrameObservation,
  match: CommandMatcher,
  trigger: AutoEmitted,
): Promise<ObservedCommand> {
  try {
    return await observation.waitForCommand(match, trigger.since, trigger.emitBudgetMs);
  } catch (error) {
    throw new CommitFailure(observation, 'the page did not send the expected command', {
      match: matcherLabel(match),
      budgetMs: trigger.emitBudgetMs,
      cause: toError(error).message,
    });
  }
}

/**
 * Find the COMMAND the page sent for this action (pressing `trigger` when it is a key), then
 * wait for the server's final decision and require `committed` + `success`. Every failure names
 * its cause:
 * 1. no matching command was sent (or the link was not live at the press and the command did
 *    not follow its recovery);
 * 2. the server did not answer before the client gave up on the send, and nothing was replayed;
 * 3. the final answer arrived after the client gave up, and nothing was replayed;
 * 4. a durable command (one replayed after a non-final end) was replayed without a final
 *    answer within its budget;
 * 5. the final answer is not a committed success, or a non-final answer ended a send that was
 *    not replayed;
 * 6. the socket closed after the last send, before its replay was due, and the link did not
 *    recover; or it recovered and no send followed at once a close that cut the send short (a
 *    close after the send ended only moves the replay window, and the send's own end, 2, 3 or
 *    5, is reported).
 */
export async function awaitCommit(
  page: Page,
  match: CommandMatcher,
  trigger: PressTarget | AutoEmitted,
): Promise<CommitReceipt> {
  const observation = commandFramesOf(page);
  return test.step(
    `command ${matcherLabel(match)}`,
    async () => {
      const command = isPressTarget(trigger)
        ? await findPressedCommand(page, observation, match, trigger)
        : await findEmittedCommand(observation, match, trigger);
      return awaitDecision(page, observation, command);
    },
    { box: true },
  );
}

function receiptOf(
  command: ObservedCommand,
  accepted: FinalResult,
  decision: Extract<Decision, { isSuccess: true }>,
  attempts: number,
): CommitReceipt {
  const elapsedMs = accepted.atMs - command.atMs;
  return {
    commandType: command.commandType,
    commandId: command.commandId,
    attempts,
    elapsedMs,
    next: { seq: accepted.seq },
    revision: decision.revision,
    state: decision.state,
    uiMessage: (what) =>
      `${command.commandType} ${command.commandId} committed (${elapsedMs}ms, send ${attempts}); ` +
      `afterwards the UI did not become: ${what}`,
  };
}

/** How one send ended without a final answer, read from the frames that followed it. */
interface SendEnd {
  /** The first of its client timeout and a non-final answer. */
  readonly answeredAtMs: number;
  readonly answeredBy: NonFinalResult['outcome'] | 'timeout';
  /** The close of the socket that carried the send, before that answer: it cut the send short. */
  readonly cut: SocketEvent | undefined;
}

/**
 * The end of `send`, including only non-final answers correlated to that attempt.
 * The transport ends a send at its answer timeout, at a non-final answer, or when the link stops
 * holding its socket (`commandTransport.ts` `send`, `deliver`, `retainGeneration`). Only the
 * close of the send's own socket cuts it, and that close may arrive after the replay on the next
 * socket, so it is not bounded by the next send.
 */
function endOfSend(
  send: ObservedCommand,
  results: readonly ObservedCommandResult[],
  sockets: readonly SocketEvent[],
): SendEnd {
  const timeoutAt = send.atMs + CLIENT_COMMAND_TIMEOUT_MS;
  const nonFinal = results.find(
    (frame): frame is NonFinalResult =>
      !isFinal(frame) && frame.sendSeq === send.seq && frame.atMs < timeoutAt,
  );
  const answeredAtMs = nonFinal?.atMs ?? timeoutAt;
  const answeredBy = nonFinal?.outcome ?? 'timeout';
  const cut = sockets.find(
    (event) =>
      event.kind === 'close' &&
      event.socketId === send.socketId &&
      event.seq > send.seq &&
      event.atMs <= answeredAtMs,
  );
  return { answeredAtMs, answeredBy, cut };
}

async function awaitDecision(
  page: Page,
  observation: CommandFrameObservation,
  command: ObservedCommand,
): Promise<CommitReceipt> {
  const { sent, received, sockets } = observation.internal;
  const { commandId, commandType } = command;
  // The latest recovery seen, keyed by the close it followed: a later close needs its own.
  let recovery: {
    readonly closeSeq: number;
    readonly socketId: number;
    readonly atMs: number;
  } | null = null;
  const sendsOf = () => sent.filter((frame) => frame.commandId === commandId);
  const resultsOf = () =>
    received.filter(
      (frame) =>
        frame.commandId === commandId && frame.sendSeq !== null && frame.sendSeq >= command.seq,
    );
  const fail = (reason: string, extra: Readonly<Record<string, unknown>> = {}): never => {
    const elapsedMs = Date.now() - command.atMs;
    throw new CommitFailure(observation, reason, {
      commandType,
      commandId,
      attempts: sendsOf().length,
      elapsedMs,
      nonFinal: resultsOf()
        .filter((frame) => !isFinal(frame))
        .map((frame) => frame.outcome),
      ...extra,
    });
  };

  for (;;) {
    observation.internal.assertHealthy();
    const now = Date.now();
    const sends = sendsOf();
    const results = resultsOf();
    const last = sends.at(-1);
    if (last === undefined) throw new Error('[FAIL-FAST] a tracked command has no send');

    const finals = results.filter(isFinal);
    const decisions = new Set(finals.map((frame) => describeDecision(frame).text));
    if (decisions.size > 1) {
      fail('two different final answers for one commandId (protocol violation)', {
        decisions: [...decisions],
      });
    }

    // A final answer counts when it lands within the client timeout of a send of this id.
    const accepted = finals.find((frame) =>
      sends.some(
        (send) => send.seq === frame.sendSeq && frame.atMs <= send.atMs + CLIENT_COMMAND_TIMEOUT_MS,
      ),
    );
    if (accepted !== undefined) {
      const decision = describeDecision(accepted);
      if (!decision.isSuccess) return fail(`the server decided ${decision.text}`);
      return receiptOf(command, accepted, decision, sends.length);
    }

    const ends = sends.map((send) => endOfSend(send, results, sockets));
    // The outbox takes one ladder step per send that ended in a non-final answer or its timeout
    // (`CommandOutbox` `#conclude`, `replayCount`); a send its socket cut short is sent again on
    // the next live socket and takes none.
    const ladderStepsBefore = (index: number): number =>
      ends.slice(0, index).filter((end) => end.cut === undefined).length;
    const ladderSteps = ladderStepsBefore(sends.length - 1);
    const replayDelayMs = replayStepMs(ladderSteps);
    const lastEnd = ends.at(-1)!;

    // The outbox holds a command while no socket is live and sends it at once on the next live
    // socket (`#advance`, `isDue`). So a close of the last send's socket after it, in flight or
    // not, that lands before its replay was due moves the replay window to the link's recovery
    // from the latest close of that socket or a newer one; a later close needs its own recovery.
    // The late close of an older socket is not a drop. A resync on the same socket
    // (`linkReducer.ts` quick recovery, at most `SYNC_TIMEOUT_MS` = 5s) has no close: its delay
    // fits the `UI_SETTLE_MS` (5s) margin of the window, and a resync that times out reopens the
    // socket.
    const closesAfter = sockets.filter(
      (event) => event.kind === 'close' && event.seq > last.seq && event.socketId >= last.socketId,
    );
    const dropped = closesAfter.find(
      (event) =>
        event.socketId === last.socketId &&
        event.atMs <= lastEnd.answeredAtMs + replayDelayMs + UI_SETTLE_MS,
    );
    let windowEnd = lastEnd.answeredAtMs + replayDelayMs + UI_SETTLE_MS;
    if (dropped !== undefined) {
      const latestClose = closesAfter.at(-1)!;
      let recoveredAtMs: number | null =
        recovery?.closeSeq === latestClose.seq ? recovery.atMs : null;
      if (recoveredAtMs === null) {
        if (!(await isLinkLive(page, observation))) {
          if (now > latestClose.atMs + RECONNECT_TIMEOUT_MS) {
            // How the last send ended tells a non-durable timeout from a cut send.
            const lastSendEndedMs = (lastEnd.cut?.atMs ?? lastEnd.answeredAtMs) - command.atMs;
            fail(
              lastEnd.cut === undefined
                ? 'the socket closed before the command was replayed; the link did not recover'
                : 'the socket closed while the command was in flight; the link did not recover',
              {
                budgetMs: RECONNECT_TIMEOUT_MS,
                lastSendEndedBy: lastEnd.cut === undefined ? lastEnd.answeredBy : 'close',
                lastSendEndedMs,
              },
            );
          }
          await observation.internal.nextChange(POLL_INTERVAL_MS);
          continue;
        }
        recoveredAtMs = Date.now();
        recovery = {
          closeSeq: latestClose.seq,
          socketId: latestClose.socketId,
          atMs: recoveredAtMs,
        };
      }
      windowEnd = recoveredAtMs + UI_SETTLE_MS;
    }

    // Only a durable command is replayed after a non-final end (`#conclude`), so a ladder step
    // taken proves it durable. Its budget covers the sends on one live link: it runs from the
    // first send, or from the first send on a socket newer than the one the latest recovery
    // replaced, and is the third send's receipt deadline from there at that send's ladder step.
    // Until a recovered link carries a send, the replay window below decides.
    const recovered = recovery;
    const anchorIndex =
      recovered === null ? 0 : sends.findIndex((send) => send.socketId > recovered.socketId);
    const anchor = sends[anchorIndex];
    const durable =
      ladderSteps > 0 && anchor !== undefined
        ? { fromMs: anchor.atMs, budgetMs: durableCommitMs(ladderStepsBefore(anchorIndex)) }
        : null;
    if (durable !== null && now > durable.fromMs + durable.budgetMs) {
      // Where the budget starts, and the recovery that moved it there.
      const budgetFromMs = durable.fromMs - command.atMs;
      const recoveredMs = recovered === null ? null : recovered.atMs - command.atMs;
      fail('a durable command was replayed without a final answer', {
        budgetMs: durable.budgetMs,
        ladderSteps,
        budgetFromMs,
        recoveredMs,
      });
    }

    if (now > windowEnd) {
      if (lastEnd.cut !== undefined) {
        // A non-durable command is sent again only within its send window from the press.
        fail('the socket closed while the command was in flight; it was not replayed', {
          recoveredMs: recovery === null ? null : recovery.atMs - command.atMs,
        });
      }
      if (lastEnd.answeredBy !== 'timeout') {
        fail(`the server answered ${lastEnd.answeredBy} and the command was not replayed`);
      }
      const timeoutAt = last.atMs + CLIENT_COMMAND_TIMEOUT_MS;
      const late = finals.find((frame) => frame.atMs > timeoutAt);
      if (late !== undefined) {
        const lateByMs = late.atMs - timeoutAt;
        fail('the final answer arrived after the client gave up on the send; it was not replayed', {
          lateByMs,
          decision: describeDecision(late).text,
        });
      }
      fail('the server did not answer before the client gave up on the send; it was not replayed', {
        clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
      });
    }
    const wakeAt =
      durable === null ? windowEnd : Math.min(windowEnd, durable.fromMs + durable.budgetMs);
    await observation.internal.nextChange(Math.max(wakeAt - Date.now(), 1));
  }
}

/**
 * Wait until the host page has acknowledged every narration batch triggered after `since`: each
 * `<game>.audio.ack` must commit, and the committed state's `isAudioPlaying` tells whether the
 * server queued another batch (`RoomAudioOrchestrator.ts`). The flag is read from the receipt,
 * not the header: a frame event can precede the page's render of it.
 *
 * Call only after an action that triggered at least one batch, with `since` taken before it.
 */
export async function awaitNarrationReleased(host: Page, since: FrameMark): Promise<void> {
  let from = since;
  for (;;) {
    const receipt = await awaitCommit(host, isAudioAck, {
      since: from,
      emitBudgetMs: AUDIO_ACK_EMIT_MS,
    });
    if (receipt.state === null) {
      throw new Error(`${receipt.commandType} requires a full snapshot for narration`);
    }
    const playing = receipt.state.isAudioPlaying;
    if (typeof playing !== 'boolean') {
      throw new Error(`${receipt.commandType} committed a state without isAudioPlaying`);
    }
    if (!playing) return;
    from = receipt.next;
  }
}

/**
 * Assert the header shows no unacknowledged narration, and return the mark to pass to
 * `awaitNarrationReleased` for the action that follows.
 */
export async function markBeforeNarration(page: Page): Promise<FrameMark> {
  await expect(page.getByTestId(TESTIDS.roomHeader)).toHaveAttribute('data-narration', 'idle');
  return commandFramesOf(page).mark();
}

// ─── Gate ───────────────────────────────────────────────────────────────────

export interface HeldCommand {
  readonly commandId: string;
  readonly command: unknown;
  /** Forward the held frame to the server. */
  release(): void;
}

export interface CommandFrameGate {
  /**
   * The next held COMMAND frame of this type, or an error after `budgetMs`: `UI_SETTLE_MS` for a
   * press, `AUDIO_ACK_EMIT_MS` for a frame the page sends on its own.
   */
  waitForHeld(commandType: string, budgetMs: number): Promise<HeldCommand>;
  /** Forward every held frame. The route itself lives until the page closes. */
  stop(): Promise<void>;
}

interface HeldWaiter {
  readonly commandType: string;
  readonly resolve: (held: HeldCommand) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * Hold matching COMMAND frames at the browser instead of delivering them, so a spec that tests
 * the in-flight state itself can assert it before releasing. Other frames are forwarded at once.
 *
 * Call before the page enters a room, and call waitForHeld before the action that sends the
 * command: only frames whose type already has a waiter are held.
 */
export async function gateCommandFrames(page: Page): Promise<CommandFrameGate> {
  const held: HeldCommand[] = [];
  const waiters: HeldWaiter[] = [];

  await page.routeWebSocket('**/ws*', (ws: WebSocketRoute) => {
    // server.send() forwards to the server; ws.send() sends back to the page.
    const server = ws.connectToServer();
    ws.onMessage((message: string | Buffer) => {
      const frame = parseSentCommand(message);
      const waiterIndex =
        frame === null ? -1 : waiters.findIndex((w) => w.commandType === frame.commandType);
      if (frame === null || waiterIndex === -1) {
        server.send(message);
        return;
      }
      const waiter = waiters.splice(waiterIndex, 1)[0]!;
      clearTimeout(waiter.timer);
      let released = false;
      const heldCommand: HeldCommand = {
        commandId: frame.commandId,
        command: frame.command,
        release: () => {
          if (released) return;
          released = true;
          const index = held.indexOf(heldCommand);
          if (index !== -1) held.splice(index, 1);
          server.send(message);
        },
      };
      held.push(heldCommand);
      waiter.resolve(heldCommand);
    });
  });

  return {
    waitForHeld(commandType: string, budgetMs: number): Promise<HeldCommand> {
      const index = held.findIndex(
        (candidate) => isRecord(candidate.command) && candidate.command.type === commandType,
      );
      if (index !== -1) return Promise.resolve(held.splice(index, 1)[0]!);
      return new Promise<HeldCommand>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            reject(
              new Error(`No COMMAND frame of type ${commandType} was held within ${budgetMs}ms`),
            ),
          budgetMs,
        );
        waiters.push({ commandType, resolve, reject, timer });
      });
    },
    async stop(): Promise<void> {
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('Command frame gate stopped'));
      }
      for (const candidate of held.splice(0)) candidate.release();
    },
  };
}
