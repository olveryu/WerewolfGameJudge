/** Authenticated generic room creation, command, read, and deletion routes. */

import {
  REASON_NO_STATE,
  REASON_NOT_HOST,
  REASON_ROOM_AUTHORITY_LOST,
  REASON_ROOM_EFFECTS_PENDING,
  REASON_ROOM_INITIALIZATION_CONFLICT,
  REASON_ROOM_INSTANCE_MISMATCH,
} from '@game-judge/game-engine/platform/protocol/reasons';
import * as Sentry from '@sentry/cloudflare';
import { Hono, type MiddlewareHandler } from 'hono';

import type { AppEnv } from '../../env';
import type { WorkerGameModuleResolver } from '../gameModules/runtimeGameModule';
import { callDurableObject } from '../http/callDurableObject';
import { jsonBody } from '../http/jsonBody';
import { REASON_RATE_LIMITED, takeRateLimitToken } from '../http/rateLimit';
import { createLogger } from '../observability/logger';
import {
  createRoomSchema,
  roomBatchSchema,
  roomCodeBodySchema,
  roomCommandSchema,
  roomLocatorBodySchema,
} from './requestSchemas';
import {
  beginRoomDeletion,
  claimRoomCreation,
  findActiveRoom,
  findActiveRooms,
  findRoomByCode,
  isCreateSaga,
  isDeleteSaga,
  resolveActiveRoom,
  type RoomDirectoryRecord,
} from './roomDirectory';
import {
  recordInterruptedRoomSaga,
  resumeRoomCreation,
  resumeRoomDeletion,
  RoomAuthorityLostError,
} from './roomSaga';
import { getGameRoomStub } from './roomStub';

const log = createLogger('room');

function publicRoom(room: Awaited<ReturnType<typeof findActiveRoom>>) {
  if (room === null) return null;
  const { roomCode, roomId, gameType, hostUserId, createdAt } = room;
  return { roomCode, roomId, gameType, hostUserId, createdAt };
}

/** Room management and the single public game-command endpoint. */
export function createRoomRoutes(
  resolveGameModule: WorkerGameModuleResolver,
  requireAuthentication: MiddlewareHandler<AppEnv>,
): Hono<AppEnv> {
  const roomRoutes = new Hono<AppEnv>();

  roomRoutes.post('/create', requireAuthentication, jsonBody(createRoomSchema), async (c) => {
    const hostUserId = c.var.userId;
    const input = c.req.valid('json');
    const module = resolveGameModule(input.gameType);
    const parsedConfig = module.parseCreateConfig(input.config);
    if (parsedConfig.kind === 'invalid') {
      return c.json({ success: false as const, reason: parsedConfig.reason }, 400);
    }

    const nowMs = Date.now();
    const claimed = await claimRoomCreation(
      c.env,
      {
        gameType: input.gameType,
        hostUserId,
        creationId: input.creationId,
        configJson: parsedConfig.configJson,
      },
      nowMs,
    );
    if (claimed.kind === 'conflict') {
      return c.json({ success: false as const, reason: REASON_ROOM_INITIALIZATION_CONFLICT }, 409);
    }
    if (isDeleteSaga(claimed.room)) {
      return c.json({ success: false as const, reason: REASON_ROOM_INITIALIZATION_CONFLICT }, 409);
    }

    try {
      const initialized = await resumeRoomCreation(c.env, claimed.room, nowMs, c.req.raw);
      if (initialized === null) {
        return c.json(
          { success: false as const, reason: REASON_ROOM_INITIALIZATION_CONFLICT },
          409,
        );
      }
      return c.json(
        {
          room: {
            roomCode: initialized.room.code,
            roomId: initialized.room.id,
            gameType: initialized.room.gameType,
            hostUserId: initialized.room.hostUserId,
            createdAt: initialized.room.createdAt,
          },
        },
        200,
      );
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      const context = {
        creationId: input.creationId,
        roomCode: claimed.room.code,
        roomId: claimed.room.id,
      };
      if (cause instanceof RoomAuthorityLostError) {
        log.error('room creation saga interrupted', context, cause);
        return c.json({ success: false as const, reason: REASON_ROOM_AUTHORITY_LOST }, 409);
      }
      // The HTTP error boundary captures rethrown exceptions with route and method tags.
      Sentry.setContext('room', context);
      log.warn('room creation saga interrupted', context);
      if (isCreateSaga(claimed.room)) {
        await recordInterruptedRoomSaga(c.env, claimed.room, 'create', cause, Date.now());
      }
      throw cause;
    }
  });

  roomRoutes.post('/command', requireAuthentication, jsonBody(roomCommandSchema), async (c) => {
    const input = c.req.valid('json');
    const resolution = await resolveActiveRoom(c.env, input.roomCode, input.roomId);
    if (resolution.kind === 'missing') {
      return c.json({ success: false as const, reason: REASON_NO_STATE }, 404);
    }
    if (resolution.kind === 'instanceMismatch') {
      return c.json({ success: false as const, reason: REASON_ROOM_INSTANCE_MISMATCH }, 409);
    }
    const { room } = resolution;
    const stub = getGameRoomStub(c.env, room.roomId, c.req.raw);
    const dispatched = await callDurableObject(() =>
      stub.dispatchUserCommand({
        roomCode: room.roomCode,
        roomId: room.roomId,
        creationId: room.creationId,
        commandId: input.commandId,
        actorUserId: c.var.userId,
        controlledSeat: input.controlledSeat,
        command: input.command,
      }),
    );
    if (dispatched.kind === 'unavailable') {
      return c.json({ success: false as const, reason: dispatched.reason }, 404);
    }
    return c.json(dispatched.result, 200);
  });

  // Knowing a room code is the authorization to watch that room (spectating is a feature), so the
  // directory lookup must not be an enumeration oracle: authenticated and throttled per user.
  roomRoutes.post('/get', requireAuthentication, jsonBody(roomCodeBodySchema), async (c) => {
    if (!(await takeRateLimitToken(c.env.ROOM_LOOKUP_LIMITER, c.var.userId))) {
      return c.json({ success: false as const, reason: REASON_RATE_LIMITED }, 429);
    }
    const { roomCode } = c.req.valid('json');
    const room = await findActiveRoom(c.env, roomCode);
    return c.json({ room: publicRoom(room) }, 200);
  });

  roomRoutes.post('/batch', requireAuthentication, jsonBody(roomBatchSchema), async (c) => {
    const { roomCodes } = c.req.valid('json');
    const admitted: string[] = [];
    for (const code of roomCodes) {
      if (!(await takeRateLimitToken(c.env.ROOM_LOOKUP_LIMITER, c.var.userId))) break;
      admitted.push(code);
    }
    const refused = { success: false as const, reason: REASON_RATE_LIMITED };
    if (admitted.length === 0) return c.json(refused, 429);
    const rooms = await findActiveRooms(c.env, admitted);
    // Older clients validate each slot independently. Only a confirmed miss may be null.
    return c.json({
      rooms: [...rooms.map(publicRoom), ...roomCodes.slice(admitted.length).map(() => refused)],
    });
  });

  roomRoutes.post('/delete', requireAuthentication, jsonBody(roomLocatorBodySchema), async (c) => {
    const { roomCode, roomId } = c.req.valid('json');
    const actorUserId = c.var.userId;
    const existing = await findRoomByCode(c.env, roomCode);
    if (existing === null || isCreateSaga(existing)) {
      return c.json({ success: false as const, reason: REASON_NO_STATE }, 404);
    }
    if (existing.id !== roomId) {
      return c.json({ success: false as const, reason: REASON_ROOM_INSTANCE_MISMATCH }, 409);
    }

    let deleting: RoomDirectoryRecord;
    if (existing.status === 'active') {
      const authorization = await callDurableObject(() =>
        getGameRoomStub(c.env, existing.id, c.req.raw).authorizeRoomDeletion({
          roomCode: existing.code,
          roomId: existing.id,
          creationId: existing.creationId,
          actorUserId,
        }),
      );
      if (!authorization.success) {
        const status =
          authorization.reason === REASON_NO_STATE
            ? 404
            : authorization.reason === REASON_ROOM_EFFECTS_PENDING
              ? 409
              : 403;
        return c.json(authorization, status);
      }
      deleting = await beginRoomDeletion(c.env, existing, actorUserId, Date.now());
    } else {
      if (!isDeleteSaga(existing)) {
        throw new Error(`Room ${roomCode} has unsupported directory status ${existing.status}`);
      }
      if (existing.deleteRequestedBy !== actorUserId) {
        return c.json({ success: false as const, reason: REASON_NOT_HOST }, 403);
      }
      deleting = existing;
    }

    try {
      const resumed = await resumeRoomDeletion(c.env, deleting, Date.now());
      if (resumed.kind !== 'deleted') {
        return c.json({ success: true as const, pending: true as const }, 202);
      }
      return c.json({ success: true as const, pending: false as const }, 200);
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      const context = {
        creationId: deleting.creationId,
        roomCode,
        roomId: deleting.id,
      };
      Sentry.setContext('room', context);
      log.warn('room deletion saga interrupted', context);
      throw cause;
    }
  });

  return roomRoutes;
}
