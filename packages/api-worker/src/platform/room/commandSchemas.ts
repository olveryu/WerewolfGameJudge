/** Strict external schemas for canonical shared room commands. */

import type {
  RoomProfileUpdate,
  RoomSeatProfile,
} from '@game-judge/game-engine/platform/room/roster';
import { z } from 'zod';

// Field order in both profile schemas must match the canonical RosterEntry
// order (platform/room/roster.ts and every game's parseRosterEntry literal):
// zod emits parsed keys in schema declaration order, and room state is
// byte-compared with JSON.stringify after a parseState rebuild, so any
// divergence makes a later rejected command look state-changing.
export const roomSeatProfileSchema: z.ZodType<RoomSeatProfile> = z.strictObject({
  displayName: z.string().min(1),
  avatarUrl: z.string().optional(),
  avatarFrame: z.string().optional(),
  seatFlair: z.string().optional(),
  seatAnimation: z.string().optional(),
  nameStyle: z.string().optional(),
  revealEffect: z.string().optional(),
  level: z.number().int().nonnegative().optional(),
});

export const roomProfileUpdateSchema: z.ZodType<RoomProfileUpdate> = z.strictObject({
  displayName: z.string().min(1).optional(),
  avatarUrl: z.string().optional(),
  avatarFrame: z.string().optional(),
  seatFlair: z.string().optional(),
  seatAnimation: z.string().optional(),
  nameStyle: z.string().optional(),
  revealEffect: z.string().optional(),
});

/** Shared room commands of a game without bots: every room command except fill-bots. */
export const ROOM_HUMAN_PUBLIC_COMMAND_SCHEMAS = [
  z.strictObject({
    type: z.literal('room.seat.take'),
    seat: z.number().int().nonnegative(),
    profile: roomSeatProfileSchema,
  }),
  z.strictObject({ type: z.literal('room.seat.leave') }),
  z.strictObject({
    type: z.literal('room.seat.kick'),
    seat: z.number().int().nonnegative(),
  }),
  z.strictObject({ type: z.literal('room.seat.clear') }),
  z.strictObject({
    type: z.literal('room.profile.update'),
    profile: roomProfileUpdateSchema,
  }),
] as const;

export const ROOM_PUBLIC_COMMAND_SCHEMAS = [
  ...ROOM_HUMAN_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({ type: z.literal('room.seat.fillBots') }),
] as const;
