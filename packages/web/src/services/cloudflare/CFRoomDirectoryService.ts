/** Cloudflare adapter for game-neutral room directory operations. */

import { type GameType, isGameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { parseRoomCode } from '@game-judge/game-engine/platform/protocol/roomCode';
import { parseRoomId } from '@game-judge/game-engine/platform/protocol/roomLocator';

import type {
  RoomCreationTransportRequest,
  RoomDirectory,
  RoomRecord,
} from '@/features/room/model/RoomDirectory';
import { UnsupportedRoomGameTypeError } from '@/features/room/model/RoomDirectory';
import type { AuthSession } from '@/platform/auth/AuthSession';
import { ApiError } from '@/platform/http/ApiError';
import { apiClient, authTokenStore } from '@/platform/http/client';

import { assertExactRoomResponseKeys, isRoomResponseRecord } from './roomResponseValidation';

function parseCreatedAt(value: unknown): Date {
  if (typeof value !== 'string') throw new Error('Room createdAt must be a string');
  const createdAt = new Date(value);
  if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== value) {
    throw new Error('Room createdAt must be a canonical ISO timestamp');
  }
  return createdAt;
}

function parseRoomRecord(value: unknown, expectedGameType?: GameType): RoomRecord {
  if (!isRoomResponseRecord(value)) throw new Error('Room response must contain an object');
  assertExactRoomResponseKeys(
    value,
    ['roomCode', 'roomId', 'gameType', 'hostUserId', 'createdAt'],
    'Room response',
  );
  const roomCode = parseRoomCode(value.roomCode);
  const roomId = parseRoomId(value.roomId);
  if (typeof value.gameType !== 'string') throw new Error('Room gameType must be a string');
  if (!isGameType(value.gameType)) throw new UnsupportedRoomGameTypeError(value.gameType);
  if (expectedGameType !== undefined && value.gameType !== expectedGameType) {
    throw new Error('Created room gameType does not match its request');
  }
  if (typeof value.hostUserId !== 'string' || value.hostUserId.length === 0) {
    throw new Error('Room hostUserId must be non-empty');
  }
  return {
    roomCode,
    roomId,
    gameType: value.gameType,
    hostUserId: value.hostUserId,
    createdAt: parseCreatedAt(value.createdAt),
  };
}

/** Operates only on room-directory endpoints and exact directory envelopes. */
export class CFRoomDirectoryService implements RoomDirectory {
  #pending?: {
    session: AuthSession | null;
    codes: string[];
    result: Promise<unknown[]>;
  };

  async createRoom(request: RoomCreationTransportRequest): Promise<RoomRecord> {
    if (request.expectedHostUserId.length === 0) {
      throw new Error('createRoom.expectedHostUserId must be non-empty');
    }
    if (request.creationId.length === 0 || request.creationId.length > 128) {
      throw new Error('createRoom.creationId must contain 1..128 characters');
    }
    return apiClient.json({
      method: 'POST',
      path: '/room/create',
      auth: 'required',
      // creationId drives the server-side create saga, so a repeated request resolves the same room.
      idempotent: true,
      body: {
        gameType: request.gameType,
        config: request.config,
        creationId: request.creationId,
      },
      decode: (value) => this.#parseCreatedRoom(value, request),
    });
  }

  #parseCreatedRoom(value: unknown, request: RoomCreationTransportRequest): RoomRecord {
    if (!isRoomResponseRecord(value)) throw new Error('Invalid /room/create response envelope');
    assertExactRoomResponseKeys(value, ['room'], '/room/create response');
    const room = parseRoomRecord(value.room, request.gameType);
    if (room.hostUserId !== request.expectedHostUserId) {
      throw new Error('/room/create identity does not match the authenticated request');
    }
    return room;
  }

  async getRoom(roomCode: string): Promise<RoomRecord | null> {
    parseRoomCode(roomCode);
    // Collect only the synchronous fan-out of a list. Never reuse an in-flight
    // result for a later visit or for another lookup of the same room.
    const session = authTokenStore.session;
    let batch = this.#pending;
    if (
      !batch ||
      batch.session !== session ||
      batch.codes.length === 5 ||
      batch.codes.includes(roomCode)
    ) {
      const codes: string[] = [];
      const result = Promise.resolve().then(() => {
        if (this.#pending?.codes === codes) this.#pending = undefined;
        if (session !== authTokenStore.session)
          throw new DOMException('Authentication changed', 'AbortError');
        return this.#lookup(codes);
      });
      batch = { session, codes, result };
      this.#pending = batch;
    }
    const index = batch.codes.push(roomCode) - 1;
    const value = (await batch.result)[index];
    if (session !== authTokenStore.session)
      throw new DOMException('Authentication changed', 'AbortError');
    if (value === null) return null;
    if (
      batch.codes.length > 1 &&
      isRoomResponseRecord(value) &&
      value.success === false &&
      value.reason === 'RATE_LIMITED'
    ) {
      assertExactRoomResponseKeys(value, ['success', 'reason'], 'Directory refusal');
      throw new ApiError({ kind: 'http', path: '/room/batch', status: 429, reason: value.reason });
    }
    const room = parseRoomRecord(value);
    if (room.roomCode !== roomCode) throw new Error('Directory returned another room code');
    return room;
  }

  #lookup(codes: string[]): Promise<unknown[]> {
    const single = codes.length === 1;
    return apiClient.json({
      method: 'POST',
      path: single ? '/room/get' : '/room/batch',
      auth: 'required',
      idempotent: true,
      body: single ? { roomCode: codes[0] } : { roomCodes: codes },
      decode: (value) => {
        if (!isRoomResponseRecord(value)) throw new Error('Invalid directory response envelope');
        assertExactRoomResponseKeys(value, [single ? 'room' : 'rooms'], 'Directory response');
        if (single) return [value.room];
        if (!Array.isArray(value.rooms) || value.rooms.length !== codes.length)
          throw new Error('Directory batch length mismatch');
        const rooms: unknown[] = value.rooms;
        return rooms;
      },
    });
  }
}
