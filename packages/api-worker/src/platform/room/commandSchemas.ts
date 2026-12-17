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
/**
 * Length caps for client-supplied seat profile fields. Room state is
 * broadcast whole to every socket after each commit and persisted as one
 * SQLite value, so an unbounded string from one player would bloat every
 * broadcast and can push the row past the storage limit.
 */
export const ROOM_PROFILE_DISPLAY_NAME_MAX_LENGTH = 64;
export const ROOM_PROFILE_AVATAR_URL_MAX_LENGTH = 2048;
export const ROOM_PROFILE_COSMETIC_ID_MAX_LENGTH = 64;

const displayNameSchema = z.string().min(1).max(ROOM_PROFILE_DISPLAY_NAME_MAX_LENGTH);
const avatarUrlSchema = z.string().max(ROOM_PROFILE_AVATAR_URL_MAX_LENGTH);
const cosmeticIdSchema = z.string().max(ROOM_PROFILE_COSMETIC_ID_MAX_LENGTH);
// Non-empty: werewolf persists the seat pet and its state codec rejects an
// empty pet id, so an empty string here would commit a state the room can
// never read back. Clients send 'none' (not '') to unequip.
const revealEffectSchema = z.string().min(1).max(ROOM_PROFILE_COSMETIC_ID_MAX_LENGTH);

export const roomSeatProfileSchema: z.ZodType<RoomSeatProfile> = z.strictObject({
  displayName: displayNameSchema,
  avatarUrl: avatarUrlSchema.optional(),
  avatarFrame: cosmeticIdSchema.optional(),
  seatFlair: cosmeticIdSchema.optional(),
  seatAnimation: cosmeticIdSchema.optional(),
  nameStyle: cosmeticIdSchema.optional(),
  revealEffect: revealEffectSchema.optional(),
  level: z.number().int().nonnegative().optional(),
});

export const roomProfileUpdateSchema: z.ZodType<RoomProfileUpdate> = z.strictObject({
  displayName: displayNameSchema.optional(),
  avatarUrl: avatarUrlSchema.optional(),
  avatarFrame: cosmeticIdSchema.optional(),
  seatFlair: cosmeticIdSchema.optional(),
  seatAnimation: cosmeticIdSchema.optional(),
  nameStyle: cosmeticIdSchema.optional(),
  revealEffect: revealEffectSchema.optional(),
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
