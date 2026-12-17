/**
 * Stable room-operation reason codes shared by every game engine.
 *
 * Transport and UI layers may translate these codes, but game modules must not
 * invent game-specific names for equivalent room operations.
 */

export const REASON_NOT_AUTHENTICATED = 'not_authenticated' as const;
export const REASON_NO_STATE = 'no_state' as const;
export const REASON_INVALID_SEAT = 'invalid_seat' as const;
export const REASON_SEAT_TAKEN = 'seat_taken' as const;
export const REASON_GAME_IN_PROGRESS = 'game_in_progress' as const;
export const REASON_NOT_SEATED = 'not_seated' as const;
export const REASON_NOT_HOST = 'not_host' as const;
export const REASON_SEAT_EMPTY = 'seat_empty' as const;
export const REASON_USER_ACTOR_REQUIRED = 'user_actor_required' as const;
export const REASON_SYSTEM_ACTOR_REQUIRED = 'system_actor_required' as const;
export const REASON_CONTROLLED_SEAT_NOT_ALLOWED = 'controlled_seat_not_allowed' as const;
export const REASON_CONTROLLED_SEAT_NOT_BOT = 'controlled_seat_not_bot' as const;
export const REASON_COMMAND_ID_CONFLICT = 'command_id_conflict' as const;
export const REASON_ROOM_INITIALIZATION_CONFLICT = 'room_initialization_conflict' as const;
export const REASON_ROOM_EFFECTS_PENDING = 'room_effects_pending' as const;
export const REASON_ROOM_INSTANCE_MISMATCH = 'room_instance_mismatch' as const;
/**
 * The game engine produced a next state its own state codec rejects. The pipeline refuses to
 * persist it (the room would otherwise fail every later read) and rejects the command instead.
 */
export const REASON_INVALID_RESULTING_STATE = 'invalid_resulting_state' as const;

/**
 * Every platform reason above, as one closed list: clients classify each one exhaustively
 * (`satisfies Record<PlatformRoomReason, …>`), so a new platform code that is not classified fails
 * to compile. The protocol contract test pins that every `REASON_*` export is listed here.
 */
export const PLATFORM_ROOM_REASONS = [
  REASON_NOT_AUTHENTICATED,
  REASON_NO_STATE,
  REASON_INVALID_SEAT,
  REASON_SEAT_TAKEN,
  REASON_GAME_IN_PROGRESS,
  REASON_NOT_SEATED,
  REASON_NOT_HOST,
  REASON_SEAT_EMPTY,
  REASON_USER_ACTOR_REQUIRED,
  REASON_SYSTEM_ACTOR_REQUIRED,
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_COMMAND_ID_CONFLICT,
  REASON_ROOM_INITIALIZATION_CONFLICT,
  REASON_ROOM_EFFECTS_PENDING,
  REASON_ROOM_INSTANCE_MISMATCH,
  REASON_INVALID_RESULTING_STATE,
] as const;

export type PlatformRoomReason = (typeof PLATFORM_ROOM_REASONS)[number];

const PLATFORM_ROOM_REASON_SET: ReadonlySet<string> = new Set(PLATFORM_ROOM_REASONS);

export function isPlatformRoomReason(reason: string): reason is PlatformRoomReason {
  return PLATFORM_ROOM_REASON_SET.has(reason);
}
