/** Generic room authority: typed RPC dispatch, atomic command pipeline, realtime gateway, outbox drain. */

import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  REASON_COMMAND_ID_CONFLICT,
  REASON_NO_STATE,
  REASON_NOT_HOST,
  REASON_ROOM_AUTHORITY_LOST,
  REASON_ROOM_EFFECTS_PENDING,
} from '@game-judge/game-engine/platform/protocol/reasons';
import type {
  BaseGameState,
  RoomSnapshot,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import { DurableObject } from 'cloudflare:workers';

import type { Env } from '../../env';
import { publicCommandId, rejectionFacts } from '../commands/commandDiagnostics';
import { type CommandDispatch, CommandPipeline } from '../commands/CommandPipeline';
import { EffectOutbox, OUTBOX_MAX_ATTEMPTS } from '../commands/EffectOutbox';
import { RoomStateStore } from '../commands/RoomStateStore';
import { initializeRoomStorage } from '../commands/storageSchema';
import { createEffectCommandId } from '../gameModules/effectCommandId';
import type {
  RuntimeWorkerGameModule,
  WorkerGameModuleResolver,
} from '../gameModules/runtimeGameModule';
import { createLogger } from '../observability/logger';
import { rejectUpgrade } from '../realtime/rejectUpgrade';
import { RoomGateway } from '../realtime/RoomGateway';
import { enqueueUserEvent } from '../userInbox/inbox';
import type { IGameRoomRPC } from './IGameRoomRPC';
import { handlePlatformRoomEffect, parsePlatformRoomEffect } from './platformEffects';
import {
  assertRoomEffectDirectory,
  findRoomByCreationId,
  isDeleteSaga,
  retireIncompatibleRoom,
} from './roomDirectory';
import type {
  AuthorizeRoomDeletionCommand,
  AuthorizeRoomDeletionResult,
  DeleteRoomStorageCommand,
  DeleteRoomStorageResult,
  DispatchInternalRoomCommand,
  DispatchRoomCommand,
  DispatchRoomResult,
  DispatchUserRoomCommand,
  InitializeRoomCommand,
  InitializeRoomResult,
  PendingOutboxEffect,
  ReadEffectReplayCommand,
  ReadRoomCommand,
  ReplayFailedEffectCommand,
  RoomInstanceIdentity,
} from './types';

const OUTBOX_DRAIN_BATCH_SIZE = 16;
const DELETION_KEY = 'room.deleting';

const log = createLogger('GameRoom');

function matchesEffectType(effect: PendingOutboxEffect): boolean {
  return (
    typeof effect.payload === 'object' &&
    effect.payload !== null &&
    'type' in effect.payload &&
    effect.payload.type === effect.effectType
  );
}

function assertEffectType(effect: PendingOutboxEffect): void {
  if (!matchesEffectType(effect)) {
    throw new Error(`Outbox effect ${effect.id} type does not match its payload`);
  }
}

function toRpcResult(dispatch: CommandDispatch): DispatchRoomResult {
  return dispatch.kind === 'unavailable'
    ? dispatch
    : { kind: 'decided', result: dispatch.result, isReplay: dispatch.isReplay };
}

export abstract class GameRoomRuntime extends DurableObject<Env> implements IGameRoomRPC {
  readonly #roomState: RoomStateStore;
  readonly #outbox: EffectOutbox;
  readonly #pipeline: CommandPipeline;
  readonly #gateway: RoomGateway;
  readonly #gameModuleResolver: WorkerGameModuleResolver;
  #isDeleting = false;
  #retired = false;
  #needsRetirement = false;
  #isStorageDeleted = false;

  protected abstract resolveGameModule(gameType: GameType): RuntimeWorkerGameModule;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#gameModuleResolver = (gameType) => this.resolveGameModule(gameType);
    this.#roomState = new RoomStateStore(ctx.storage, this.#gameModuleResolver);
    this.#outbox = new EffectOutbox(ctx.storage);
    this.#pipeline = new CommandPipeline({
      storage: ctx.storage,
      roomState: this.#roomState,
      outbox: this.#outbox,
      resolveGameModule: this.#gameModuleResolver,
    });
    this.#gateway = new RoomGateway(ctx, env, {
      readSnapshot: () =>
        this.#isStorageDeleted || this.#retired ? null : this.#roomState.readSnapshot(),
      readRoomIdentity: () => {
        if (this.#isStorageDeleted || this.#retired) return null;
        const room = this.#roomState.readInitialization();
        return room === null
          ? null
          : {
              roomCode: room.roomCode,
              gameType: room.gameType,
              roomId: ctx.id.toString(),
              creationId: room.creationId,
            };
      },
      dispatchCommand: (request, identity) => this.#dispatchExternal(identity, request),
    });
    void ctx.blockConcurrencyWhile(async () => {
      const initialization = await initializeRoomStorage(ctx.storage);
      const deleting = ctx.storage.kv.get(DELETION_KEY);
      if (deleting !== undefined && deleting !== true) {
        throw new Error('Invalid room deletion marker');
      }
      this.#retired = initialization === 'retired';
      this.#isDeleting = deleting === true || this.#retired;
      if (this.#retired) {
        this.#gateway.closeAll(REALTIME_CLOSE_CODE.ROOM_DELETED, 'room_deleted');
        const room = this.#roomState.readInitialization();
        if (room && this.#outbox.hasOutstandingEffects()) {
          const module = this.#gameModuleResolver(room.gameType);
          const count = this.#outbox.expireRoomActions(
            room.gameType,
            (effect) =>
              matchesEffectType(effect) && module.expiresWithRoom(effect.payload, room.creationId),
            Date.now(),
          );
          if (count) log.info('expired room-only effects', { roomId: ctx.id.toString(), count });
        }
        this.#needsRetirement = deleting !== true;
        if (this.#needsRetirement) {
          log.info('retiring incompatible room', { roomId: ctx.id.toString() });
        }
      }
      if (initialization === 'discarded') {
        log.warn('discarded room storage with an unsupported schema', {
          roomId: ctx.id.toString(),
        });
      }
      await this.#scheduleAlarm();
    });
  }

  // ─── RPC ──────────────────────────────────────────────────────────────────

  async initializeRoom(command: InitializeRoomCommand): Promise<InitializeRoomResult> {
    this.#assertIdentityFields(command);
    // A delayed RPC can wake an empty object after deleteAll and eviction. The directory
    // owns the creation claim; recheck the local fence after yielding to D1.
    const claim = await findRoomByCreationId(this.env, command.creationId);
    if (this.#isDeleting) return { success: false, reason: REASON_NO_STATE };
    const existing = this.#readRoomInstance(command);
    if (claim === null || claim.id !== command.roomId || isDeleteSaga(claim)) {
      return { success: false, reason: REASON_NO_STATE };
    }
    if (
      claim.code !== command.roomCode ||
      claim.gameType !== command.gameType ||
      claim.hostUserId !== command.hostUserId ||
      claim.configJson !== canonicalJson(command.config)
    ) {
      throw new Error('Room initialization does not match the directory claim');
    }
    if (existing === null && claim.status === 'active') {
      return { success: false, authorityLost: true, reason: REASON_ROOM_AUTHORITY_LOST };
    }
    return this.#roomState.initialize(command, Date.now());
  }

  async dispatchUserCommand(command: DispatchUserRoomCommand): Promise<DispatchRoomResult> {
    if (command.actorUserId.length === 0) {
      throw new Error('dispatchUserCommand.actorUserId must be non-empty');
    }
    return toRpcResult(
      await this.#dispatchExternal(command, {
        roomCode: command.roomCode,
        commandId: command.commandId,
        actor: { kind: 'user', userId: command.actorUserId },
        controlledSeat: command.controlledSeat,
        command: command.command,
      }),
    );
  }

  async dispatchInternalCommand(command: DispatchInternalRoomCommand): Promise<DispatchRoomResult> {
    if (command.systemActorId.length === 0) {
      throw new Error('dispatchInternalCommand.systemActorId must be non-empty');
    }
    return toRpcResult(
      await this.#dispatchExternal(command, {
        roomCode: command.roomCode,
        commandId: command.commandId,
        actor: { kind: 'system', effectId: command.systemActorId },
        controlledSeat: null,
        command: command.command,
      }),
    );
  }

  /** Requeue only effects whose owning game explicitly permits audited recovery. */
  async replayFailedEffect(command: ReplayFailedEffectCommand): Promise<void> {
    const room = this.#retired
      ? this.#readRoomInitialization(command)
      : this.#readRoomInstance(command);
    if (room === null) throw new Error('Cannot replay an effect without its room');
    if (command.id.trim().length === 0 || command.reason.trim().length === 0) {
      throw new Error('Replay requires a request ID and reason');
    }
    await this.#outbox.replayFailedEffect(
      command.id,
      command.effectId,
      command.reason,
      Date.now(),
      (effect) => {
        if (effect.scope !== 'game' || effect.gameType !== room.gameType) return false;
        assertEffectType(effect);
        return this.#gameModuleResolver(room.gameType).canReplayFailedEffect(effect.payload);
      },
    );
  }

  /** Read recovery audit data for the exact immutable room instance. */
  async readEffectReplay(
    command: ReadEffectReplayCommand,
  ): Promise<Record<string, SqlStorageValue> | null> {
    if (this.#retired) this.#readRoomInitialization(command);
    else this.#readRoomInstance(command);
    return this.#outbox.readReplay(command.id);
  }

  async getSnapshot(
    command: ReadRoomCommand,
  ): Promise<RoomSnapshot<BaseGameState<GameType>> | null> {
    if (this.#isStorageDeleted || this.#retired) return null;
    this.#readRoomInstance(command);
    return this.#roomState.readSnapshot();
  }

  async authorizeRoomDeletion(
    command: AuthorizeRoomDeletionCommand,
  ): Promise<AuthorizeRoomDeletionResult> {
    if (this.#isDeleting) return { success: false, reason: REASON_NO_STATE };
    const room = this.#readRoomInitialization(command);
    if (room === null) return { success: false, reason: REASON_NO_STATE };
    if (command.actorUserId !== room.hostUserId) {
      return { success: false, reason: REASON_NOT_HOST };
    }
    if (this.#outbox.hasOutstandingEffects()) {
      return { success: false, reason: REASON_ROOM_EFFECTS_PENDING };
    }
    return { success: true };
  }

  async deleteRoomStorage(command: DeleteRoomStorageCommand): Promise<DeleteRoomStorageResult> {
    this.#assertIdentityFields(command);
    if (this.#isStorageDeleted) return { success: true };

    this.#readRoomInitialization(command);
    if (!this.#isDeleting) {
      this.ctx.storage.kv.put(DELETION_KEY, true);
      this.#isDeleting = true;
    }
    // The directory already refuses this room to public traffic; sockets opened earlier must not
    // keep committing commands (and new effects) while outstanding effects delay the deletion.
    this.#gateway.closeAll(REALTIME_CLOSE_CODE.ROOM_DELETED, 'room_deleted');
    if (this.#outbox.hasOutstandingEffects()) {
      if (
        this.#retired ||
        !command.shouldDiscardFailedEffects ||
        this.#outbox.hasPendingEffects()
      ) {
        return { success: false, reason: REASON_ROOM_EFFECTS_PENDING };
      }
      const discardedFailedEffectCount = this.#outbox.discardFailedEffects();
      log.warn('discarded failed effects during stale room deletion', {
        roomCode: command.roomCode,
        discardedFailedEffectCount,
      });
    }

    // deleteAll() leaves the alarm armed; an orphaned alarm would wake and re-initialize this object.
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.#isStorageDeleted = true;
    return { success: true };
  }

  // ─── Alarm: stale-socket sweep + outbox drain ─────────────────────────────────

  async alarm(): Promise<void> {
    if (this.#isStorageDeleted) return;
    if (this.#needsRetirement) {
      await retireIncompatibleRoom(this.env, this.ctx.id.toString(), Date.now());
      if (this.#isStorageDeleted) return;
      this.ctx.storage.kv.put(DELETION_KEY, true);
      this.#needsRetirement = false;
    }
    if (!this.#retired) this.#gateway.sweep(Date.now());
    for (let processed = 0; processed < OUTBOX_DRAIN_BATCH_SIZE; processed += 1) {
      const claim = await this.#outbox.claimNextDue(Date.now());
      if (claim.kind === 'empty') break;
      if (claim.kind === 'exhausted') {
        const exhausted = new Error('Outbox effect exhausted after interrupted delivery');
        log.error(
          'outbox effect exhausted',
          {
            roomId: this.ctx.id.toString(),
            revision: claim.effect.createdRevision,
            effectType: claim.effect.effectType,
            attemptCount: claim.effect.attemptCount,
          },
          exhausted,
          { gameType: claim.effect.gameType, effectType: claim.effect.effectType },
        );
        await this.#terminalizeEffect(claim.effect, exhausted);
        continue;
      }
      const { effect } = claim;
      try {
        await this.#executeEffect(effect);
        this.#outbox.markSucceeded(effect.id, Date.now());
      } catch (error) {
        const cause = error instanceof Error ? error : new Error(String(error));
        log.error(
          'outbox effect failed',
          {
            roomId: this.ctx.id.toString(),
            revision: effect.createdRevision,
            effectType: effect.effectType,
            attemptCount: effect.attemptCount,
          },
          cause,
          { gameType: effect.gameType, effectType: effect.effectType },
        );
        if (effect.attemptCount >= OUTBOX_MAX_ATTEMPTS) {
          await this.#terminalizeEffect(effect, cause);
        } else {
          this.#outbox.markFailed(effect, cause, Date.now());
        }
      }
    }
    await this.#scheduleAlarm();
  }

  // ─── WebSocket (Hibernation API) ──────────────────────────────────────────

  /** Admission after the public route authenticated, verified the upgrade and resolved the directory. */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/websocket') return new Response('Not Found', { status: 404 });
    if (this.#isDeleting) {
      return rejectUpgrade(REALTIME_CLOSE_CODE.ROOM_DELETED, 'room_deleted');
    }

    const userId = url.searchParams.get('userId');
    const roomCode = url.searchParams.get('roomCode');
    const roomId = url.searchParams.get('roomId');
    const creationId = url.searchParams.get('creationId');
    if (!userId || !roomCode || !roomId || !creationId) {
      throw new Error('Room socket admission requires userId and the full room identity');
    }
    // The directory still points here but this object holds no state for that instance
    // (storage discarded on an unsupported schema, or never initialized): terminal for the client.
    if (this.#readRoomInitialization({ roomCode, roomId, creationId }) === null) {
      const error = new Error('Room socket admission found no authoritative state');
      log.error(error.message, { phase: 'admission', roomCode, roomId }, error);
      return rejectUpgrade(REALTIME_CLOSE_CODE.STATE_UNAVAILABLE, 'state_unavailable');
    }

    const pair = new WebSocketPair();
    await this.#gateway.accept(pair[1], userId, Date.now());
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (this.#isDeleting) {
      socket.close(REALTIME_CLOSE_CODE.ROOM_DELETED, 'room_deleted');
      return;
    }
    await this.#gateway.handleMessage(socket, message);
  }

  async webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
    wasClean: boolean,
  ): Promise<void> {
    this.#gateway.handleClose(socket, code, reason, wasClean);
  }

  async webSocketError(socket: WebSocket, _error: unknown): Promise<void> {
    log.warn('websocket error', { roomId: this.ctx.id.toString(), readyState: socket.readyState });
    socket.close(1011, 'socket_error');
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  /** Both RPC actor kinds and sockets are external; only the outbox may drain during deletion. */
  async #dispatchExternal(
    identity: RoomInstanceIdentity,
    command: DispatchRoomCommand,
  ): Promise<CommandDispatch> {
    const nowMs = Date.now();
    const dispatch = await this.ctx.storage.transaction<CommandDispatch>(async () => {
      if (this.#isDeleting || this.#isStorageDeleted)
        return { kind: 'unavailable', reason: REASON_NO_STATE };
      const room = this.#readRoomInstance(identity);
      if (!room) return { kind: 'unavailable', reason: REASON_NO_STATE };
      return this.#pipeline.dispatchInTransaction(room, command, nowMs);
    });
    if (dispatch.kind === 'unavailable') {
      log.info('room command unavailable', {
        roomId: this.ctx.id.toString(),
        roomCode: identity.roomCode,
        source: command.actor.kind,
        commandId: command.actor.kind === 'user' ? publicCommandId(command.commandId) : undefined,
        userId: command.actor.kind === 'user' ? command.actor.userId : undefined,
      });
    } else {
      this.#afterDecision(dispatch, command.command);
    }
    return dispatch;
  }

  /** Called only after storage.transaction resolves, including effect and terminal commands. */
  #afterDecision(dispatch: Extract<CommandDispatch, { kind: 'decided' }>, command?: unknown): void {
    const { result, isReplay, shouldBroadcast, diagnostic } = dispatch;
    const { quietSuccess, ...context } = diagnostic;
    const roomId = this.ctx.id.toString();
    if (!quietSuccess) {
      const decision = result.kind === 'committed' ? result.outcome : result;
      log.info('room command decided', {
        ...context,
        ...(context.source === 'user' && decision.kind !== 'success'
          ? rejectionFacts(context.gameType, command, decision.reason)
          : {}),
        roomId,
        isReplay,
        decision: result.kind,
        outcome:
          result.kind === 'committed'
            ? result.outcome.kind
            : result.reason === REASON_COMMAND_ID_CONFLICT
              ? 'conflict'
              : 'rejected',
        shouldBroadcast,
      });
    }
    if (!isReplay && shouldBroadcast && result.kind === 'committed') {
      const delivered = this.#gateway.broadcastState(
        result.snapshot,
        dispatch.commandType,
        context.commandId,
        dispatch.delta,
      );
      if (!quietSuccess) {
        log.info('room state delivery', { ...context, roomId, delivered });
      }
    }
  }

  async #terminalizeEffect(effect: PendingOutboxEffect, cause: Error): Promise<void> {
    if (this.#retired) {
      this.#outbox.markFailed(effect, cause, Date.now());
      return;
    }
    const commandId = await createEffectCommandId('outbox:terminal-failure', effect.id);
    assertEffectType(effect);
    // The failure command and the terminal outbox mark commit together; broadcast only after.
    const dispatched = await this.ctx.storage.transaction(async () => {
      const room = this.#isStorageDeleted ? null : this.#roomState.read();
      if (room === null || room.gameType !== effect.gameType) {
        throw new Error(`Cannot terminalize effect ${effect.id} without its room`);
      }
      const command =
        effect.scope === 'game'
          ? this.#gameModuleResolver(room.gameType).getEffectFailureCommand(
              effect.payload,
              room.state,
            )
          : null;
      let terminal: CommandDispatch | null = null;
      if (command !== null) {
        terminal = await this.#pipeline.dispatchInTransaction(
          room,
          {
            roomCode: room.roomCode,
            commandId,
            actor: { kind: 'system', effectId: effect.id },
            controlledSeat: null,
            command,
          },
          Date.now(),
        );
        if (
          terminal.kind !== 'decided' ||
          terminal.result.kind !== 'committed' ||
          terminal.result.outcome.kind !== 'success'
        ) {
          throw new Error(`Outbox terminal command ${commandId} did not commit successfully`);
        }
      }
      this.#outbox.markFailedInTransaction(effect, cause, Date.now());
      return terminal;
    });
    if (dispatched?.kind === 'decided') this.#afterDecision(dispatched);
  }

  async #executeEffect(effect: PendingOutboxEffect): Promise<void> {
    assertEffectType(effect);
    const activeRoom = this.#retired ? null : this.#roomState.read();
    const room = this.#retired ? this.#roomState.readInitialization() : activeRoom;
    if (room === null) throw new Error(`Room effect ${effect.id} has no room state`);
    if (room.gameType !== effect.gameType) {
      throw new Error(`Game effect ${effect.id} does not match its room`);
    }
    const directoryIdentity = {
      roomId: this.ctx.id.toString(),
      roomCode: room.roomCode,
      creationId: room.creationId,
    };
    await assertRoomEffectDirectory(this.env, directoryIdentity);
    if (effect.scope === 'platform') {
      await handlePlatformRoomEffect(
        effect.id,
        parsePlatformRoomEffect(effect.payload),
        directoryIdentity,
        this.env,
      );
      return;
    }

    const delivery = {
      bindings: this.env,
      effectId: effect.id,
      roomIdentity: directoryIdentity,
      createdRevision: effect.createdRevision,
      deliveryAttemptCount: effect.attemptCount,
      publishUserEvent: async (userId: string, eventId: string, message: object) => {
        await enqueueUserEvent(this.env.DB, { userId, eventId, message });
        this.#gateway.notifyInbox(userId);
      },
    };
    const module = this.#gameModuleResolver(room.gameType);
    if (activeRoom === null) {
      return module.handleEffect(effect.payload, { ...delivery, state: null });
    }
    await module.handleEffect(effect.payload, {
      ...delivery,
      state: activeRoom.state,
      dispatchInternal: async (commandId, command, isCurrent) => {
        const nowMs = Date.now();
        const dispatched = await this.ctx.storage.transaction(async () => {
          const current = this.#isStorageDeleted ? null : this.#readRoomInstance(directoryIdentity);
          if (current === null || current.gameType !== effect.gameType)
            throw new Error(`Internal effect command ${commandId} has no room state`);
          if (isCurrent && !isCurrent(current.state)) return null;
          return this.#pipeline.dispatchInTransaction(
            current,
            {
              roomCode: current.roomCode,
              commandId,
              actor: { kind: 'system', effectId: effect.id },
              controlledSeat: null,
              command,
            },
            nowMs,
          );
        });
        if (dispatched === null) return null;
        if (dispatched.kind !== 'decided') {
          throw new Error(`Internal effect command ${commandId} has no room state`);
        }
        this.#afterDecision(dispatched);
        return dispatched.result;
      },
    });
  }

  /** The DO has one alarm; it fires at the earliest of the next outbox effect and the next sweep. */
  async #scheduleAlarm(): Promise<void> {
    const nowMs = Date.now();
    const dueAt = [
      this.#outbox.readNextAvailableAt(),
      this.#retired ? null : this.#gateway.nextSweepAt(nowMs),
      this.#needsRetirement ? nowMs : null,
    ].filter((at): at is number => at !== null);
    if (dueAt.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const nextAt = Math.min(...dueAt);
    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm === null || existingAlarm > nextAt) {
      await this.ctx.storage.setAlarm(nextAt);
    }
  }

  #assertIdentityFields(identity: RoomInstanceIdentity): void {
    if (
      identity.roomId.length === 0 ||
      identity.roomCode.length === 0 ||
      identity.creationId.length === 0
    ) {
      throw new Error('Room instance identity fields must be non-empty');
    }
    if (identity.roomId !== this.ctx.id.toString()) {
      throw new Error('Room identity does not match the addressed Durable Object');
    }
  }

  #assertRoomStorageIdentity(
    identity: RoomInstanceIdentity,
    stored: Pick<RoomInstanceIdentity, 'roomCode' | 'creationId'>,
  ): void {
    if (stored.roomCode !== identity.roomCode || stored.creationId !== identity.creationId) {
      throw new Error('Room identity does not match Durable Object storage');
    }
  }

  #readRoomInitialization(identity: RoomInstanceIdentity) {
    this.#assertIdentityFields(identity);
    const initialization = this.#roomState.readInitialization();
    if (initialization === null) return null;
    this.#assertRoomStorageIdentity(identity, initialization);
    return initialization;
  }

  #readRoomInstance(identity: RoomInstanceIdentity) {
    this.#assertIdentityFields(identity);
    const room = this.#roomState.read();
    if (room === null) return null;
    this.#assertRoomStorageIdentity(identity, room);
    return room;
  }
}
