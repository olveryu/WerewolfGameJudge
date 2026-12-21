/** Forward-recoverable orchestration between the D1 directory and room Durable Objects. */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  REASON_NO_STATE,
  REASON_ROOM_EFFECTS_PENDING,
} from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { Env } from '../../env';
import { createLogger } from '../observability/logger';
import {
  activateRoomCreation,
  deleteRoomDirectoryEntry,
  isDeleteSaga,
  listRoomsForReconciliation,
  recordRoomSagaFailure,
  type RoomDirectoryRecord,
  SYSTEM_ROOM_EXPIRY_ACTOR,
} from './roomDirectory';
import { getGameRoomStub } from './roomStub';
import type { InitializeRoomResult } from './types';

const ROOM_RECONCILIATION_BATCH_SIZE = 100;

const log = createLogger('room-saga');

export class RoomAuthorityLostError extends Error {
  constructor(roomCode: string) {
    super(`Active room ${roomCode} has no authoritative state`);
    this.name = 'RoomAuthorityLostError';
  }
}

export interface InitializedDirectoryRoom {
  readonly room: RoomDirectoryRecord;
  readonly snapshot: Extract<InitializeRoomResult, { success: true }>['snapshot'];
}

type ResumedRoomDeletion =
  { readonly kind: 'deleted' | 'superseded' } | { readonly kind: 'pending'; readonly cause: Error };

function parseCanonicalConfig(room: RoomDirectoryRecord): unknown {
  const config: unknown = JSON.parse(room.configJson);
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new Error(`Room ${room.code} config_json must contain an object`);
  }
  return config;
}

function assertInitializedIdentity(
  room: RoomDirectoryRecord,
  state: BaseGameState<GameType>,
): void {
  if (
    state.roomCode !== room.code ||
    state.gameType !== room.gameType ||
    state.hostUserId !== room.hostUserId
  ) {
    throw new Error(`Room ${room.code} initialized with mismatched authoritative identity`);
  }
}

/** Null means deletion superseded this request, not a failed creation to retry. */
export async function resumeRoomCreation(
  env: Env,
  room: RoomDirectoryRecord,
  nowMs: number,
  request?: Request,
): Promise<InitializedDirectoryRoom | null> {
  if (isDeleteSaga(room)) {
    throw new Error(`Room creation ${room.creationId} cannot resume from ${room.status}`);
  }
  const stub = getGameRoomStub(env, room.id, request);
  const initialized = await stub.initializeRoom({
    roomCode: room.code,
    roomId: room.id,
    gameType: room.gameType,
    hostUserId: room.hostUserId,
    config: parseCanonicalConfig(room),
    creationId: room.creationId,
  });
  if (!initialized.success) {
    // A game may reject config with an arbitrary reason. Only the DO can attest to state loss.
    if (initialized.authorityLost) throw new RoomAuthorityLostError(room.code);
    if (initialized.reason === REASON_NO_STATE) return null;
    throw new Error(`Room ${room.code} initialization rejected: ${initialized.reason}`);
  }
  assertInitializedIdentity(room, initialized.snapshot.state);
  const activeRoom = room.status === 'active' ? room : await activateRoomCreation(env, room, nowMs);
  if (activeRoom === null) return null;
  return { room: activeRoom, snapshot: initialized.snapshot };
}

/** Delete exact DO storage first, then remove only the matching deleting directory row. */
export async function resumeRoomDeletion(
  env: Env,
  room: RoomDirectoryRecord,
  nowMs: number,
): Promise<ResumedRoomDeletion> {
  if (!isDeleteSaga(room)) {
    throw new Error(`Room deletion ${room.creationId} cannot resume from ${room.status}`);
  }
  try {
    const deleted = await getGameRoomStub(env, room.id).deleteRoomStorage({
      roomCode: room.code,
      roomId: room.id,
      creationId: room.creationId,
      shouldDiscardFailedEffects: room.deleteRequestedBy === SYSTEM_ROOM_EXPIRY_ACTOR,
    });
    if (deleted.success) {
      await deleteRoomDirectoryEntry(env, room);
      return { kind: 'deleted' };
    }
    if (deleted.reason !== REASON_ROOM_EFFECTS_PENDING) {
      throw new Error(`Room ${room.code} deletion rejected: ${deleted.reason}`);
    }
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    await recordInterruptedRoomSaga(env, room, 'delete', cause, nowMs);
    throw cause;
  }
  // Don't catch a bookkeeping failure here: retrying the write could count this attempt twice.
  const cause = new Error(`Room ${room.code} deletion blocked: ${REASON_ROOM_EFFECTS_PENDING}`);
  const result = await recordInterruptedRoomSaga(env, room, 'delete', cause, nowMs);
  if (result !== 'recorded') return { kind: result };
  return { kind: 'pending', cause };
}

/**
 * Persist a saga interruption. When the directory write fails too, both causes surface together:
 * the original interruption is the root cause and must not be replaced by the bookkeeping error.
 */
export async function recordInterruptedRoomSaga(
  env: Env,
  room: RoomDirectoryRecord,
  operation: 'create' | 'delete',
  cause: Error,
  nowMs: number,
): ReturnType<typeof recordRoomSagaFailure> {
  try {
    return await recordRoomSagaFailure(env, room, operation, cause, nowMs);
  } catch (recordError) {
    throw new AggregateError(
      [cause, recordError],
      `Room ${room.code} ${operation} saga was interrupted and the failure could not be recorded`,
      { cause: recordError },
    );
  }
}

async function reconcileOneRoom(
  env: Env,
  room: RoomDirectoryRecord,
  nowMs: number,
): Promise<'completed' | 'superseded'> {
  if (isDeleteSaga(room)) {
    const deletion = await resumeRoomDeletion(env, room, nowMs);
    // HTTP acknowledges pending work, but a scheduled pass must still alert on incomplete cleanup.
    if (deletion.kind === 'pending') throw deletion.cause;
    return deletion.kind === 'deleted' ? 'completed' : 'superseded';
  }
  if (room.status === 'active') throw new Error(`Active room ${room.code} cannot be reconciled`);
  try {
    const created = await resumeRoomCreation(env, room, nowMs);
    return created === null ? 'superseded' : 'completed';
  } catch (error) {
    if (error instanceof RoomAuthorityLostError) throw error;
    const cause = error instanceof Error ? error : new Error(String(error));
    await recordInterruptedRoomSaga(env, room, 'create', cause, nowMs);
    throw cause;
  }
}

/** Each constituent failure has already been reported with its room context. */
export class RoomReconciliationError extends AggregateError {}

/** Reconcile every due room independently, then surface all failures to the scheduled event. */
export async function reconcileRoomDirectory(env: Env, nowMs: number): Promise<number> {
  const dueRooms = await listRoomsForReconciliation(env, nowMs, ROOM_RECONCILIATION_BATCH_SIZE);
  const failures: Error[] = [];
  let reconciled = 0;

  for (const candidate of dueRooms) {
    if (candidate.kind === 'invalid') {
      failures.push(candidate.error);
      log.error('invalid room reconciliation row', {
        roomCode: candidate.roomCode,
        error: candidate.error,
        message: candidate.error.message,
      });
      continue;
    }
    const { room } = candidate;
    try {
      if ((await reconcileOneRoom(env, room, nowMs)) === 'completed') reconciled += 1;
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      failures.push(cause);
      log.error(
        'room reconciliation failed',
        {
          roomCode: room.code,
          creationId: room.creationId,
          status: room.status,
          error: cause.message,
        },
        cause,
        { roomStatus: room.status, gameType: room.gameType },
      );
    }
  }

  if (failures.length > 0) {
    throw new RoomReconciliationError(
      failures,
      `${failures.length} room saga reconciliation failures`,
    );
  }
  return reconciled;
}
