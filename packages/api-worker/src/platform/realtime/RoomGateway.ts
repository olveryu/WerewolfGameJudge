/**
 * Durable Object WebSocket gateway for one room: admission, correlated sync, broadcast,
 * and inbox hints. Owns every socket side effect so the room authority never touches
 * `ctx.getWebSockets()` directly.
 *
 * Uses the Hibernation API: sockets carry a `user:<id>` tag plus a serialized attachment so the
 * gateway can identify each socket's owner after the object is evicted and woken.
 *
 * Stale sockets are closed by a periodic sweep driven from the DO alarm: keepalive pings are
 * answered by the runtime without waking the object, so only the sweep can notice a peer that
 * vanished without a Close frame (airplane mode, killed process). The keepalive contract, shared
 * with the client, lives in the engine's `platform/realtime/keepalive`.
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type {
  BaseGameState,
  RoomSnapshot,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import {
  isKeepaliveStale,
  KEEPALIVE_REQUEST,
  KEEPALIVE_RESPONSE,
  KEEPALIVE_STALE_AFTER_MS,
} from '@game-judge/game-engine/platform/realtime/keepalive';
import {
  type CommandFrame,
  createCommandDecidedFrame,
  createCommandThrottledFrame,
  createCommandUnavailableFrame,
  createDeltaFrame,
  createRevisionReceipt,
  createStateUpdateFrame,
  createSyncCurrentFrame,
  createSyncSnapshotFrame,
  getRoomContract,
  INBOX_HINT_FRAME,
  parseClientFrame,
  RealtimeProtocolError,
} from '@game-judge/game-engine/platform/realtime/protocol';

import type { Env } from '../../env';
import { publicCommandId } from '../commands/commandDiagnostics';
import type { CommandDispatch } from '../commands/CommandPipeline';
import { requestWakeNoLaterThan } from '../commands/roomAlarm';
import { createLogger } from '../observability/logger';
import type { DispatchRoomCommand, RoomInstanceIdentity } from '../room/types';
import {
  getWebSocketMessageByteLength,
  type RealtimeTrafficMessageType,
  recordRealtimeTraffic,
} from '../telemetry/realtimeTraffic';

const USER_SOCKET_TAG_PREFIX = 'user:';
/** Alarm cadence for the half-open sweep while at least one socket is attached. */
export const STALE_SOCKET_SWEEP_INTERVAL_MS = 30_000;
/**
 * Per-socket cap on commands awaiting a result. Legitimate concurrency is ~3 (one stroke flush,
 * one single-flight user action, one auto-submission), so 16 leaves a wide margin and only trips
 * on a bug or a flooding client. Over the cap the gateway answers throttled instead of closing
 * the socket: closing would trigger a reconnect plus durable replay and amplify the flood.
 */
export const MAX_PENDING_COMMANDS_PER_SOCKET = 16;

const log = createLogger('RoomGateway');

/** Only public notifications need to name the action that caused an update. */
const PUBLIC_NOTIFICATIONS = new Set([
  'room.seat.kick',
  'room.seat.clear',
  'werewolf.roles.assign',
  'werewolf.game.begin',
  'werewolf.game.restart',
]);

/** Reported by the runtime for a connection lost without a Close frame. */
const ABNORMAL_CLOSURE_CODE = 1006;
/** Codes Workers rejects in `close()`: reserved for local conditions, never sent in a frame. */
const RESERVED_CLOSE_CODES: ReadonlySet<number> = new Set([1004, 1005, 1006, 1015]);

function isSendableCloseCode(code: number): boolean {
  return code >= 1000 && code <= 4999 && !RESERVED_CLOSE_CODES.has(code);
}

/** Only opaque correlation fields are safe for skipped and failed delivery logs. */
interface DeliveryContext {
  readonly messageType: RealtimeTrafficMessageType;
  readonly roomCode?: string;
  readonly commandId?: string;
  readonly gameType?: GameType;
  readonly revision?: number;
}

interface SocketAttachment {
  readonly userId: string;
  readonly connectedAtMs: number;
}

type GatewayIdentity = RoomInstanceIdentity & { readonly gameType: GameType };

export interface RoomGatewayDeps {
  /** Current authoritative snapshot, or null when the room has no state. */
  readSnapshot(): RoomSnapshot<BaseGameState<GameType>> | null;
  /** Immutable identity of the room this object serves, or null when no room is stored. */
  readRoomIdentity(): GatewayIdentity | null;
  /** Run one user command through the pipeline (and broadcast when it commits). */
  dispatchCommand(
    request: DispatchRoomCommand,
    identity: RoomInstanceIdentity,
  ): Promise<CommandDispatch>;
}

function userSocketTag(userId: string): string {
  return `${USER_SOCKET_TAG_PREFIX}${userId}`;
}

function readAttachment(socket: WebSocket): SocketAttachment {
  const attachment: unknown = socket.deserializeAttachment();
  if (
    typeof attachment !== 'object' ||
    attachment === null ||
    !('userId' in attachment) ||
    typeof attachment.userId !== 'string' ||
    attachment.userId.length === 0 ||
    !('connectedAtMs' in attachment) ||
    typeof attachment.connectedAtMs !== 'number' ||
    !Number.isSafeInteger(attachment.connectedAtMs)
  ) {
    throw new Error('Room socket attachment is missing or malformed');
  }
  return { userId: attachment.userId, connectedAtMs: attachment.connectedAtMs };
}

export class RoomGateway {
  readonly #ctx: DurableObjectState;
  readonly #env: Env;
  readonly #deps: RoomGatewayDeps;
  /** Commands sent on a socket that have not received a COMMAND_RESULT yet. */
  readonly #pendingCommands = new WeakMap<WebSocket, number>();

  constructor(ctx: DurableObjectState, env: Env, deps: RoomGatewayDeps) {
    this.#ctx = ctx;
    this.#env = env;
    this.#deps = deps;
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(KEEPALIVE_REQUEST, KEEPALIVE_RESPONSE),
    );
  }

  /** Accept an authenticated socket and arm the sweep alarm. */
  async accept(socket: WebSocket, userId: string, nowMs: number): Promise<void> {
    if (userId.length === 0) throw new Error('Room socket requires a non-empty userId');
    this.#ctx.acceptWebSocket(socket, [userSocketTag(userId)]);
    const attachment: SocketAttachment = { userId, connectedAtMs: nowMs };
    socket.serializeAttachment(attachment);
    await requestWakeNoLaterThan(this.#ctx.storage, this.#sweepDeadline(nowMs, nowMs));
  }

  /** Handle one inbound frame. Any protocol violation closes the socket with 1002. */
  async handleMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let frame: ReturnType<typeof parseClientFrame>;
    try {
      if (typeof message !== 'string') throw new Error('WebSocket client message must be text');
      frame = parseClientFrame(JSON.parse(message));
    } catch (error) {
      if (error instanceof RealtimeProtocolError && error.contractMismatch) {
        this.#rejectContract(socket, message, this.#deps.readRoomIdentity());
        return;
      }
      this.#record('INVALID_CLIENT_MESSAGE', message, 1);
      // JSON and schema diagnostics can include untrusted frame contents.
      const errorMessage = error instanceof SyntaxError ? 'Invalid JSON' : 'Invalid client frame';
      log.error('invalid websocket client message', { errorMessage }, new Error(errorMessage));
      socket.close(REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 'protocol_error');
      return;
    }
    const identity = this.#deps.readRoomIdentity();
    if (identity && frame.contract !== getRoomContract(identity.gameType)) {
      this.#rejectContract(socket, message, identity);
      return;
    }
    this.#record(frame.type, message, 1);
    if (frame.type === 'COMMAND') {
      await this.#handleCommand(socket, frame, identity);
      return;
    }

    const snapshot = identity && this.#deps.readSnapshot();
    if (snapshot === null) {
      const error = new Error('Initialized room has no authoritative snapshot');
      log.error('state sync failed', { errorMessage: error.message }, error);
      socket.close(REALTIME_CLOSE_CODE.STATE_UNAVAILABLE, 'state_unavailable');
      return;
    }
    const response =
      frame.knownRevision === snapshot.revision
        ? createSyncCurrentFrame(frame.requestId, snapshot.revision)
        : createSyncSnapshotFrame(frame.requestId, snapshot);
    this.#reply(socket, JSON.stringify(response), {
      messageType: 'SYNC_RESULT',
      roomCode: snapshot.state.roomCode,
      gameType: snapshot.gameType,
      revision: snapshot.revision,
    });
  }

  /**
   * The peer sent a Close frame. A hibernatable socket must acknowledge it even with automatic
   * close replies enabled (Workers WebSocket "Close behavior"); a sendable code and its reason are
   * echoed, a reserved one is answered without a code. 1006 reports an abnormal disconnect: there
   * is no Close frame to acknowledge. After our own close the call does nothing.
   */
  handleClose(socket: WebSocket, code: number, reason: string, wasClean: boolean): void {
    log.info('websocket closed by peer', {
      roomId: this.#ctx.id.toString(),
      roomCode: this.#deps.readRoomIdentity()?.roomCode ?? null,
      userId: readAttachment(socket).userId,
      code,
      wasClean,
    });
    if (code === ABNORMAL_CLOSURE_CODE) return;
    if (isSendableCloseCode(code)) socket.close(code, reason);
    else socket.close();
  }

  /** Run one COMMAND frame through the pipeline and answer only the sending socket. */
  #rejectContract(
    socket: WebSocket,
    message: string | ArrayBuffer,
    identity: GatewayIdentity | null,
  ): void {
    this.#record('INVALID_CLIENT_MESSAGE', message, 1);
    log.info('room protocol mismatch', {
      roomId: this.#ctx.id.toString(),
      roomCode: identity?.roomCode ?? null,
      gameType: identity?.gameType,
      userId: readAttachment(socket).userId,
      expectedContract: identity && getRoomContract(identity.gameType),
    });
    socket.close(REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 'version_mismatch');
  }

  async #handleCommand(
    socket: WebSocket,
    frame: CommandFrame,
    identity: GatewayIdentity | null,
  ): Promise<void> {
    const commandId = publicCommandId(frame.commandId);
    const roomId = this.#ctx.id.toString();
    let attachment: SocketAttachment;
    try {
      attachment = readAttachment(socket);
    } catch (error) {
      log.error('command without a socket attachment', { roomId, commandId }, error);
      socket.close(1011, 'command_failed');
      return;
    }
    if (identity === null) {
      log.info('room command unavailable', { roomId, commandId, userId: attachment.userId });
      this.#reply(socket, JSON.stringify(createCommandUnavailableFrame(frame.commandId)), {
        messageType: 'COMMAND_RESULT',
        commandId,
      });
      return;
    }
    if (frame.roomCode !== identity.roomCode) {
      log.error('command room code does not match this room', {
        roomId,
        commandId,
        roomCode: identity.roomCode,
      });
      socket.close(REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 'protocol_error');
      return;
    }
    const pending = (this.#pendingCommands.get(socket) ?? 0) + 1;
    if (pending > MAX_PENDING_COMMANDS_PER_SOCKET) {
      log.warn('command throttled: too many pending commands', {
        roomId,
        commandId,
        userId: attachment.userId,
        roomCode: identity.roomCode,
        pending,
      });
      this.#reply(socket, JSON.stringify(createCommandThrottledFrame(frame.commandId)), {
        messageType: 'COMMAND_RESULT',
        roomCode: identity.roomCode,
        commandId,
      });
      return;
    }
    this.#pendingCommands.set(socket, pending);
    try {
      let dispatch: CommandDispatch;
      try {
        dispatch = await this.#deps.dispatchCommand(
          {
            roomCode: frame.roomCode,
            commandId: frame.commandId,
            actor: { kind: 'user', userId: attachment.userId },
            controlledSeat: frame.controlledSeat,
            command: frame.command,
          },
          identity,
        );
      } catch (error) {
        log.error(
          'command dispatch failed',
          { roomId, roomCode: identity.roomCode, commandId },
          error,
        );
        socket.close(1011, 'command_failed');
        return;
      }
      // The command was awaited: the peer may have left meanwhile, which `#reply` logs and skips.
      const resultContext: DeliveryContext = {
        messageType: 'COMMAND_RESULT',
        roomCode: identity.roomCode,
        commandId,
        gameType: dispatch.kind === 'decided' ? dispatch.diagnostic.gameType : undefined,
        revision: dispatch.kind === 'decided' ? dispatch.diagnostic.revision : undefined,
      };
      if (dispatch.kind === 'unavailable') {
        this.#reply(
          socket,
          JSON.stringify(createCommandUnavailableFrame(frame.commandId)),
          resultContext,
        );
        return;
      }
      this.#reply(
        socket,
        JSON.stringify(
          (dispatch.delta || dispatch.revisionReceipt) && dispatch.result.kind === 'committed'
            ? createRevisionReceipt(roomId, dispatch.result)
            : createCommandDecidedFrame(frame.commandId, dispatch.result),
        ),
        resultContext,
      );
    } finally {
      const remaining = (this.#pendingCommands.get(socket) ?? 1) - 1;
      if (remaining <= 0) this.#pendingCommands.delete(socket);
      else this.#pendingCommands.set(socket, remaining);
    }
  }

  /** Alarm entry: close half-open sockets (peers that vanished without a Close frame). */
  sweep(nowMs: number): void {
    this.#closeStaleSockets(nowMs);
  }

  /** When the next sweep should run, or null once no open socket is attached. */
  nextSweepAt(nowMs: number): number | null {
    const sockets = this.#openSockets();
    if (!sockets.length) return null;
    let oldest = nowMs;
    for (const socket of sockets) {
      oldest = Math.min(oldest, this.#lastSeen(socket));
    }
    return this.#sweepDeadline(nowMs, oldest);
  }

  #lastSeen(socket: WebSocket): number {
    return (
      this.#ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ??
      readAttachment(socket).connectedAtMs
    );
  }

  #sweepDeadline(nowMs: number, lastSeenMs: number): number {
    const staleAfter = lastSeenMs + KEEPALIVE_STALE_AFTER_MS;
    // Delivery can finish much later than the sweep. Don't add another interval then.
    if (nowMs > staleAfter) return nowMs;
    const next = nowMs + STALE_SOCKET_SWEEP_INTERVAL_MS;
    // Keep the original cadence at the exact threshold, including a one-ms late wake.
    return next < staleAfter ? next + STALE_SOCKET_SWEEP_INTERVAL_MS : next;
  }

  broadcastState(
    snapshot: RoomSnapshot<BaseGameState<GameType>>,
    commandType: string | null,
    commandId?: string,
    delta?: object,
  ): number {
    const sockets = this.#openSockets();
    if (sockets.length === 0) return 0;
    if (commandType === '') throw new Error('StateUpdateFrame requires a non-empty command type');
    const notification =
      commandType !== null && PUBLIC_NOTIFICATIONS.has(commandType) ? commandType : null;
    const context: DeliveryContext = {
      messageType: 'STATE_UPDATE',
      roomCode: snapshot.state.roomCode,
      gameType: snapshot.gameType,
      revision: snapshot.revision,
      commandId,
    };
    return this.#broadcast(
      sockets,
      context,
      JSON.stringify(
        delta
          ? createDeltaFrame(this.#ctx.id.toString(), snapshot, notification, delta)
          : createStateUpdateFrame(snapshot, notification),
      ),
    );
  }

  /** Close sockets whose keepalive went stale; the rest stay open. */
  #closeStaleSockets(nowMs: number): void {
    for (const socket of this.#openSockets()) {
      const isStale = isKeepaliveStale({
        connectedAtMs: this.#lastSeen(socket),
        lastKeepaliveAtMs: null,
        nowMs,
      });
      if (isStale) socket.close(1001, 'keepalive_timeout');
    }
  }

  /** A server-initiated close keeps the socket listed until the peer answers; skip those. */
  #openSockets(tag?: string): WebSocket[] {
    return this.#ctx.getWebSockets(tag).filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  /** Tell one user's sockets that their account inbox has new rows. Silent when offline. */
  notifyInbox(userId: string): void {
    this.#broadcast(
      this.#openSockets(userSocketTag(userId)),
      { messageType: 'INBOX_HINT' },
      JSON.stringify(INBOX_HINT_FRAME),
    );
  }

  closeAll(code: number, reason: string): void {
    for (const socket of this.#openSockets()) socket.close(code, reason);
  }

  #broadcast(sockets: readonly WebSocket[], context: DeliveryContext, message: string): number {
    let deliveryCount = 0;
    for (const socket of sockets) {
      if (this.#deliver(socket, message, context)) deliveryCount += 1;
    }
    if (deliveryCount > 0) this.#record(context.messageType, message, deliveryCount);
    return deliveryCount;
  }

  /** Answer the socket that sent the frame; counted only when it was delivered. */
  #reply(socket: WebSocket, message: string, context: DeliveryContext): boolean {
    if (!this.#deliver(socket, message, context)) return false;
    this.#record(context.messageType, message, 1);
    return true;
  }

  /**
   * The gateway's only write to a socket. A socket that is not OPEN has left, closed by the peer
   * or by us: per the Workers WebSocket state table a send then throws or is discarded, so the
   * delivery is skipped and logged. Isolate send failures after commit: the failed peer must
   * resync, but it cannot invalidate the decision or prevent delivery to other peers.
   */
  #deliver(socket: WebSocket, message: string, context: DeliveryContext): boolean {
    if (socket.readyState !== WebSocket.OPEN) {
      log.info('websocket peer already left; delivery skipped', {
        ...context,
        roomId: this.#ctx.id.toString(),
        userId: readAttachment(socket).userId,
        readyState: socket.readyState,
      });
      return false;
    }
    try {
      socket.send(message);
      return true;
    } catch (error) {
      log.error('websocket send failed', { ...context, roomId: this.#ctx.id.toString() }, error);
      socket.close(1011, 'send_failed');
      return false;
    }
  }

  #record(
    messageType: RealtimeTrafficMessageType,
    message: string | ArrayBuffer,
    deliveryCount: number,
  ): void {
    recordRealtimeTraffic(this.#env.REQUEST_TRAFFIC, {
      messageType,
      payloadBytes: getWebSocketMessageByteLength(message),
      deliveryCount,
      deploymentId: this.#env.CF_VERSION_METADATA.id,
    });
  }
}
