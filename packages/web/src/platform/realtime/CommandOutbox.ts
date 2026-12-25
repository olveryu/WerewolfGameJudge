/**
 * CommandOutbox — the one delivery pipeline for room commands in one link epoch.
 *
 * Same intent (controlledSeat + canonical command) shares one commandId and one pending outcome.
 * One rule delivers every intent: it is sent only while the link is live, and an intent whose
 * socket went away before the answer is sent again on the next live socket under the same
 * commandId (the server's receipt answers a repeated commandId with its first decision). The
 * caller's `dispatch()` promise stays pending across those sends.
 *
 * What ends an intent besides a server decision depends on `durable`:
 * - non-durable: kept in memory, and sent only within `COMMAND_SEND_WINDOW_MS` of its dispatch.
 *   A link that is not live for that long ends it `undelivered` (`network`). An answer that is
 *   not a decision (none in time, throttled, room unavailable) ends it at once, as that outcome.
 * - durable: persisted before the first send and kept until the server decides, across socket
 *   generations, page reloads and non-decisions (replayed on `REPLAY_LADDER_MS`).
 * Either kind ends `cancelled` when the epoch ends.
 *
 * An intent that only a live socket can move on is held: `#advance` marks it, and the held
 * intents are published on every change (`onHeldCommands`) for the notice that tells the user
 * their action goes out by itself.
 */
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { RoomCommandProtocolError } from '@game-judge/game-engine/platform/protocol/commandResult';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import {
  controlledSeatSchema,
  roomCommandPayloadSchema,
} from '@game-judge/game-engine/platform/realtime/protocol';

import { realtimeLog } from '@/utils/logger';

import type { CommandTransport } from './commandTransport';
import { type HeldCommand, NO_HELD_COMMANDS } from './heldCommands';
import { SOCKET_OPEN_TIMEOUT_MS, SYNC_TIMEOUT_MS } from './linkReducer';
import type { DurableCommandRecord, OutboxStorage } from './outboxStorage';
import { REPLAY_LADDER_MS } from './replayLadder';
import { isFrequentCommand, type RecordLinkEvent } from './roomDiagnostics';
import type {
  DispatchOptions,
  DispatchOutcome,
  PreparedCommand,
  RoomIdentity,
  TimerHandle,
} from './types';

/**
 * How long a non-durable command waits for a live link, from its dispatch: one full connection
 * attempt (socket open, then sync). A send that started inside the window runs to its own answer
 * or answer timeout.
 */
export const COMMAND_SEND_WINDOW_MS = SOCKET_OPEN_TIMEOUT_MS + SYNC_TIMEOUT_MS;

interface PendingIntent<TState extends BaseGameState<string>> {
  readonly diagnostics: { readonly startedAt: number; replay: boolean; taskId?: string } | null;
  readonly prepared: PreparedCommand<object>;
  readonly label: string;
  readonly durable: boolean;
  /** Non-durable: no send starts after this. Null for a durable intent. */
  readonly sendDeadlineAtMs: number | null;
  /** Socket generation the last send went out on; null before the first. */
  attemptedGeneration: number | null;
  /** Sends made so far. */
  attempts: number;
  /** Ladder steps taken (durable non-decisions on a live socket). */
  replayCount: number;
  nextReplayAtMs: number | null;
  isInFlight: boolean;
  /** Since when the intent waits for a live socket; null while it does not. */
  heldSinceMs: number | null;
  /** Callers waiting for the intent's outcome. */
  readonly waiters: Array<{
    readonly resolve: (outcome: DispatchOutcome<TState>) => void;
    readonly reject: (error: unknown) => void;
  }>;
}

export interface CommandOutboxOptions<TState extends BaseGameState<string>> {
  readonly record: RecordLinkEvent;
  readonly identity: RoomIdentity<string>;
  readonly epoch: number;
  readonly transport: CommandTransport<TState>;
  readonly storage: OutboxStorage;
  readonly captureOutboxError: (error: unknown) => void;
  readonly newCommandId: () => string;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, delayMs: number) => TimerHandle;
  readonly clearTimeout: (handle: TimerHandle) => void;
  /** Called with every committed snapshot so the link can converge before the caller sees it. */
  readonly onCommitted: (outcome: Extract<DispatchOutcome<TState>, { kind: 'committed' }>) => void;
  readonly onPendingDurableCount: (count: number) => void;
  /** Called with the intents waiting for a live socket whenever that list changes. */
  readonly onHeldCommands: (commands: readonly HeldCommand[]) => void;
}

/** The socket was not there, or went away before the answer: the server said nothing. */
function isSocketLoss<TState extends BaseGameState<string>>(
  outcome: DispatchOutcome<TState>,
): boolean {
  return outcome.kind === 'undelivered' && outcome.cause === 'network';
}

export class CommandOutbox<TState extends BaseGameState<string>> {
  readonly #options: CommandOutboxOptions<TState>;
  readonly #intents = new Map<string, PendingIntent<TState>>();
  readonly #abort = new AbortController();
  #liveGeneration: number | null = null;
  #wakeTimer: TimerHandle | null = null;
  #publishedHeld = NO_HELD_COMMANDS;
  #disposed = false;

  constructor(options: CommandOutboxOptions<TState>) {
    this.#options = options;
  }

  /** Load persisted durable intents for this room/user; they are sent once the link is live. */
  restore(): void {
    this.#assertActive();
    const { identity, storage } = this.#options;
    for (const record of storage.load(identity.room.roomId, identity.userId)) {
      if (record.roomId !== identity.room.roomId || record.userId !== identity.userId) {
        throw new Error('[FAIL-FAST] Durable command belongs to another room or user');
      }
      if (record.roomCode !== identity.room.roomCode) {
        throw new Error('[FAIL-FAST] Durable command roomCode changed for one room instance');
      }
      const prepared = this.#prepare(record.command, record.controlledSeat, record.commandId);
      const key = intentKey(prepared);
      if (this.#intents.has(key)) {
        storage.retireDuplicate(record);
        realtimeLog.info('duplicate durable command retired on restore');
        continue;
      }
      this.#intents.set(key, this.#newIntent(prepared, record.label, true, record.taskId, true));
    }
    this.#publishCount();
    this.#advance();
  }

  /** Resolves with the intent's outcome: the server's decision, or what ended it (see above). */
  dispatch(command: object, options: DispatchOptions): Promise<DispatchOutcome<TState>> {
    this.#assertActive();
    roomCommandPayloadSchema.parse(command);
    controlledSeatSchema.parse(options.controlledSeat);
    const probe = this.#prepare(command, options.controlledSeat, 'probe');
    const key = intentKey(probe);
    let intent = this.#intents.get(key);
    if (intent === undefined) {
      const prepared = this.#prepare(command, options.controlledSeat, this.#options.newCommandId());
      intent = this.#register(key, prepared, options.label, options.durable, options.taskId);
    } else if (intent.durable !== options.durable) {
      throw new Error('[FAIL-FAST] Durability changed for one pending intent');
    }
    const waiters = intent.waiters;
    const outcome = new Promise<DispatchOutcome<TState>>((resolve, reject) => {
      waiters.push({ resolve, reject });
    });
    this.#advance();
    return outcome;
  }

  /** The link is live on `generation` (null: not live): send what is due on it. */
  setLiveGeneration(generation: number | null): void {
    this.#assertActive();
    this.#liveGeneration = generation;
    this.#advance();
  }

  countDurable(): number {
    let count = 0;
    for (const intent of this.#intents.values()) if (intent.durable) count += 1;
    return count;
  }

  /**
   * The room instance is gone for good (deleted, or replaced behind this room code): no decision
   * can ever arrive, so its persisted intents go with it instead of lingering for the retention
   * window and counting against the device's record limit. Ends the epoch like `dispose`.
   */
  abandon(): void {
    this.#assertActive();
    this.dispose();
    const { identity, storage } = this.#options;
    const report = (error: unknown): void => {
      realtimeLog.error(
        'failed to discard vanished room commands',
        {
          roomCode: identity.room.roomCode,
          roomId: identity.room.roomId,
        },
        error,
      );
      this.#options.captureOutboxError(error);
    };
    let discarded: number;
    try {
      discarded = storage.discard(identity.room.roomId, identity.userId, report);
    } catch (error) {
      report(error);
      return;
    }
    if (discarded > 0) {
      realtimeLog.warn('durable commands discarded with their room instance', {
        roomCode: identity.room.roomCode,
        discarded,
      });
    }
  }

  /** End the epoch: in-flight sends abort, every waiter settles as cancelled, storage is kept. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearWakeTimer();
    this.#abort.abort(new DOMException('Room link epoch ended', 'AbortError'));
    for (const intent of this.#intents.values()) {
      const cancelled: DispatchOutcome<TState> = {
        kind: 'cancelled',
        commandId: intent.prepared.commandId,
      };
      this.#recordSettlement(intent, cancelled);
      for (const waiter of intent.waiters) waiter.resolve(cancelled);
      intent.waiters.length = 0;
    }
    this.#intents.clear();
    this.#publishCount();
    this.#publishHeld();
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  #prepare<TCommand extends object>(
    command: TCommand,
    controlledSeat: number | null,
    commandId: string,
  ): PreparedCommand<TCommand> {
    const { identity, epoch } = this.#options;
    deepFreeze(command, new Set());
    return Object.freeze({
      epoch,
      roomCode: identity.room.roomCode,
      roomId: identity.room.roomId,
      commandId,
      command,
      controlledSeat,
    });
  }

  #newIntent(
    prepared: PreparedCommand<object>,
    label: string,
    durable: boolean,
    taskId: string | undefined,
    restored = false,
  ): PendingIntent<TState> {
    return {
      diagnostics: isFrequentCommand(prepared.command)
        ? null
        : { startedAt: performance.now(), replay: restored, taskId },
      prepared,
      label,
      durable,
      sendDeadlineAtMs: durable ? null : this.#options.now() + COMMAND_SEND_WINDOW_MS,
      attemptedGeneration: null,
      attempts: 0,
      replayCount: 0,
      nextReplayAtMs: null,
      isInFlight: false,
      heldSinceMs: null,
      waiters: [],
    };
  }

  #register(
    key: string,
    prepared: PreparedCommand<object>,
    label: string,
    durable: boolean,
    taskId: string | undefined,
  ): PendingIntent<TState> {
    if (durable) {
      const { identity, storage, now } = this.#options;
      const record: DurableCommandRecord = {
        roomCode: prepared.roomCode,
        roomId: prepared.roomId,
        userId: identity.userId,
        commandId: prepared.commandId,
        command: prepared.command,
        controlledSeat: prepared.controlledSeat,
        label,
        ...(taskId === undefined ? {} : { taskId }),
        createdAtMs: now(),
      };
      storage.save(record);
    }
    const intent = this.#newIntent(prepared, label, durable, taskId);
    this.#intents.set(key, intent);
    this.#publishCount();
    return intent;
  }

  /**
   * The one pass that moves intents forward: end the non-durable ones whose send window passed,
   * send every intent due on the live socket, mark the ones only a live socket can move on as
   * held, publish the held list and arm the next wake.
   */
  #advance(): void {
    this.#clearWakeTimer();
    const generation = this.#liveGeneration;
    const now = this.#options.now();
    const waitsUntilMs: number[] = [];
    for (const [key, intent] of [...this.#intents]) {
      if (intent.isInFlight) continue;
      if (intent.sendDeadlineAtMs !== null && intent.sendDeadlineAtMs <= now) {
        this.#giveUp(key, intent);
      } else if (generation !== null && isDue(intent, generation, now)) {
        this.#send(key, intent, generation);
      } else if (generation === null || intent.nextReplayAtMs === null) {
        // Not live, or already sent on this socket with no ladder step to wait for (the socket
        // is going away): only the next live socket moves it on. A non-durable intent waits
        // for it until its send window ends.
        this.#hold(intent);
        if (intent.sendDeadlineAtMs !== null) waitsUntilMs.push(intent.sendDeadlineAtMs);
      } else {
        // Live, and waiting for its ladder step (a durable intent after a non-decision). It was
        // held if the link left `live` meanwhile and came back on the same socket.
        this.#resumeLadder(intent);
        waitsUntilMs.push(intent.nextReplayAtMs);
      }
    }
    this.#publishHeld();
    if (waitsUntilMs.length === 0) return;
    this.#wakeTimer = this.#options.setTimeout(
      () => {
        this.#wakeTimer = null;
        this.#advance();
      },
      Math.max(0, Math.min(...waitsUntilMs) - now),
    );
  }

  #send(key: string, intent: PendingIntent<TState>, generation: number): void {
    if (intent.heldSinceMs !== null) {
      realtimeLog.info('held command sent', {
        commandId: intent.prepared.commandId,
        durable: intent.durable,
        heldMs: this.#options.now() - intent.heldSinceMs,
        attempt: intent.attempts + 1,
      });
      intent.heldSinceMs = null;
    }
    intent.attemptedGeneration = generation;
    intent.attempts += 1;
    intent.nextReplayAtMs = null;
    intent.isInFlight = true;
    void this.#awaitAnswer(key, intent, generation);
  }

  async #awaitAnswer(
    key: string,
    intent: PendingIntent<TState>,
    generation: number,
  ): Promise<void> {
    const isCurrent = (): boolean => !this.#disposed && this.#intents.get(key) === intent;
    try {
      const outcome = await this.#options.transport.send(
        intent.prepared,
        generation,
        this.#abort.signal,
        () => {
          if (intent.diagnostics === null) return;
          this.#options.record({
            type: intent.diagnostics.replay ? 'room.command.replayed' : 'room.command.sent',
            taskId: intent.diagnostics.taskId,
            commandId: intent.prepared.commandId,
          });
          intent.diagnostics.replay = true;
        },
      );
      if (!isCurrent()) return;
      intent.isInFlight = false;
      this.#conclude(key, intent, outcome);
    } catch (error) {
      // The server broke the contract, or its answer could not be applied: not retryable.
      if (!isCurrent()) return;
      this.#recordSettlement(intent, null);
      intent.isInFlight = false;
      if (intent.waiters.length === 0) {
        const reason = error instanceof RoomCommandProtocolError ? 'protocol' : 'unexpected';
        const diagnostic = new Error(`Restored room command failed: ${reason}`);
        realtimeLog.error(
          'restored command failed',
          { commandId: intent.prepared.commandId, taskId: intent.diagnostics?.taskId, reason },
          diagnostic,
        );
        this.#options.captureOutboxError(diagnostic);
      }
      for (const waiter of intent.waiters) waiter.reject(error);
      this.#forget(key, intent);
    }
    this.#advance();
  }

  /** What one send's outcome means for its intent: settled, kept for the next socket, or laddered. */
  #conclude(key: string, intent: PendingIntent<TState>, outcome: DispatchOutcome<TState>): void {
    if (outcome.kind === 'committed') this.#options.onCommitted(outcome);
    if (outcome.kind === 'committed' || outcome.kind === 'rejected') {
      this.#settle(key, intent, outcome);
      return;
    }
    // Kept as it is: `#advance` holds it and sends it again on the next live socket.
    if (isSocketLoss(outcome)) return;
    if (!intent.durable) {
      this.#settle(key, intent, outcome);
      return;
    }
    const ladderIndex = Math.min(intent.replayCount, REPLAY_LADDER_MS.length - 1);
    intent.replayCount += 1;
    intent.nextReplayAtMs = this.#options.now() + REPLAY_LADDER_MS[ladderIndex]!;
  }

  /**
   * The intent starts waiting for a live socket (a no-op while it already does). `attempts` tells
   * why in the log: 0, it was never sent; more, its socket went away before a decision.
   */
  #hold(intent: PendingIntent<TState>): void {
    if (intent.heldSinceMs !== null) return;
    intent.heldSinceMs = this.#options.now();
    realtimeLog.info('command held until the link is live', {
      commandId: intent.prepared.commandId,
      durable: intent.durable,
      attempts: intent.attempts,
    });
  }

  /** A held intent is back on a live socket it was already sent on: its ladder step decides. */
  #resumeLadder(intent: PendingIntent<TState>): void {
    if (intent.heldSinceMs === null) return;
    realtimeLog.info('held command resumes its replay ladder', {
      commandId: intent.prepared.commandId,
      heldMs: this.#options.now() - intent.heldSinceMs,
    });
    intent.heldSinceMs = null;
  }

  /** A non-durable intent's send window passed with no live socket to send it on. */
  #giveUp(key: string, intent: PendingIntent<TState>): void {
    const { commandId } = intent.prepared;
    realtimeLog.warn('command given up: the link was not live within its send window', {
      commandId,
      sendWindowMs: COMMAND_SEND_WINDOW_MS,
      attempts: intent.attempts,
    });
    this.#settle(key, intent, { kind: 'undelivered', commandId, cause: 'network' });
  }

  #settle(key: string, intent: PendingIntent<TState>, outcome: DispatchOutcome<TState>): void {
    if (!this.#disposed) this.#recordSettlement(intent, outcome);
    for (const waiter of intent.waiters) waiter.resolve(outcome);
    this.#forget(key, intent);
  }

  #recordSettlement(intent: PendingIntent<TState>, outcome: DispatchOutcome<TState> | null): void {
    if (intent.diagnostics === null) return;
    this.#options.record({
      type: 'room.command.settled',
      taskId: intent.diagnostics.taskId,
      commandId: intent.prepared.commandId,
      ...(outcome?.kind === 'undelivered' ? { cause: outcome.cause } : {}),
      durationMs: Math.round(performance.now() - intent.diagnostics.startedAt),
      ...(outcome?.kind === 'committed'
        ? { outcome: outcome.outcome.kind, revision: outcome.snapshot.revision }
        : { outcome: outcome?.kind ?? 'protocolError' }),
    });
  }

  /** Cleanup cannot change a decided outcome or put the intent back on the replay ladder. */
  #forget(key: string, intent: PendingIntent<TState>): void {
    intent.waiters.length = 0;
    this.#intents.delete(key);
    if (intent.durable) {
      const { commandId } = intent.prepared;
      try {
        this.#options.storage.remove(commandId);
      } catch (error) {
        realtimeLog.error('failed to remove finished durable command', { commandId }, error);
        this.#options.captureOutboxError(error);
      }
    }
    this.#publishCount();
  }

  #clearWakeTimer(): void {
    if (this.#wakeTimer === null) return;
    this.#options.clearTimeout(this.#wakeTimer);
    this.#wakeTimer = null;
  }

  #publishCount(): void {
    this.#options.onPendingDurableCount(this.countDurable());
  }

  /** Publish the held intents when the list differs from the one last published. */
  #publishHeld(): void {
    const held: HeldCommand[] = [];
    for (const intent of this.#intents.values()) {
      if (intent.heldSinceMs === null) continue;
      held.push({ commandId: intent.prepared.commandId, label: intent.label });
    }
    const published = this.#publishedHeld;
    const isUnchanged =
      held.length === published.length &&
      held.every((command, index) => command.commandId === published[index]?.commandId);
    if (isUnchanged) return;
    this.#publishedHeld = held.length === 0 ? NO_HELD_COMMANDS : Object.freeze(held);
    this.#options.onHeldCommands(this.#publishedHeld);
  }

  #assertActive(): void {
    if (this.#disposed) throw new Error('[FAIL-FAST] CommandOutbox belongs to an ended epoch');
  }
}

/** Due on live socket `generation`: not sent on it yet, or its ladder step has come. */
function isDue<TState extends BaseGameState<string>>(
  intent: PendingIntent<TState>,
  generation: number,
  nowMs: number,
): boolean {
  if (intent.attemptedGeneration !== generation) return true;
  return intent.nextReplayAtMs !== null && intent.nextReplayAtMs <= nowMs;
}

function intentKey(prepared: PreparedCommand<object>): string {
  return canonicalJson({ controlledSeat: prepared.controlledSeat, command: prepared.command });
}

function deepFreeze(value: unknown, ancestors: Set<object>): void {
  if (value === null || typeof value !== 'object') return;
  if (ancestors.has(value)) throw new Error('Room command must not contain circular references');
  ancestors.add(value);
  for (const item of Array.isArray(value) ? value : Object.values(value))
    deepFreeze(item, ancestors);
  ancestors.delete(value);
  Object.freeze(value);
}
