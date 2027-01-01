/** Strict schemas for the game-agnostic /room HTTP boundary. */

import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import {
  commandIdSchema,
  controlledSeatSchema,
  roomCommandPayloadSchema,
} from '@game-judge/game-engine/platform/realtime/protocol';
import { z } from 'zod';

const roomCodeSchema = z.string().regex(ROOM_CODE_PATTERN);
const roomIdSchema = z.string().min(1).max(128);

/** POST /room/create */
export const createRoomSchema = z.strictObject({
  gameType: z.enum(GAME_TYPES),
  config: z.record(z.string(), z.unknown()),
  creationId: z.string().min(1).max(128),
});

/** POST /room/command */
export const roomCommandSchema = z.strictObject({
  roomCode: roomCodeSchema,
  roomId: roomIdSchema,
  commandId: commandIdSchema,
  command: roomCommandPayloadSchema,
  controlledSeat: controlledSeatSchema,
});

/** POST /room/get */
export const roomCodeBodySchema = z.strictObject({
  roomCode: roomCodeSchema,
});

/** One recent-room sheet, charged per lookup including missing rooms. */
export const roomBatchSchema = z.strictObject({
  roomCodes: z.array(roomCodeSchema).min(1).max(5),
});

/** POST /room/delete */
export const roomLocatorBodySchema = z.strictObject({
  roomCode: roomCodeSchema,
  roomId: roomIdSchema,
});
