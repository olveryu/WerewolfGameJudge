/** Canonical transitions for room creation and room-owned subflows. */
import { parseRoomCode } from '@game-judge/game-engine/platform/protocol/roomCode';
import type { NavigateFunction } from 'react-router';

/** Navigation state marking a room entered right after its creation. */
export interface RoomLocationState {
  readonly entryReason: 'created';
}

export function roomPath(roomCode: string): string {
  return `/room/${parseRoomCode(roomCode)}`;
}

/** Leaves the room flow for Home, replacing the room entry so Back does not reopen it. */
export function exitRoomFlow(navigate: NavigateFunction): void {
  void navigate('/', { replace: true });
}

/** Replaces the creation flow with the new room. */
export function replaceWithCreatedRoom(navigate: NavigateFunction, roomCode: string): void {
  const state: RoomLocationState = { entryReason: 'created' };
  void navigate(roomPath(roomCode), { replace: true, state });
}

/** Returns from a room subpage (config, guide, notepad) to its room. */
export function returnToActiveRoom(navigate: NavigateFunction, roomCode: string): void {
  void navigate(roomPath(roomCode), { replace: true });
}

/** Opens a room from the admin room list; Back returns to the admin page. */
export function enterRoomFromAdmin(navigate: NavigateFunction, roomCode: string): void {
  void navigate(roomPath(roomCode));
}

/**
 * Re-enters the current room by reloading the document: the room link, its queries and the room
 * entry all start again from the server, the one sure way out of a room whose replies the client
 * no longer understands (the 重新进入 key of those alerts).
 */
function reenterRoom(): void {
  window.location.reload();
}

/** The 重新进入 key, for `handleError`'s `feedback` and `showActionAlert`. */
export const REENTER_ROOM_ACTION = { text: '重新进入', onPress: reenterRoom } as const;

/**
 * Leaves a room the server no longer has for Home, as a document load replacing the room entry: it
 * needs no router (seat and profile controllers have none) and drops every link and query of the
 * gone room (the 返回大厅 key of the room-gone alert).
 */
function leaveGoneRoom(): void {
  window.location.replace('/');
}

/** The 返回大厅 key of the room-gone alert. */
export const LEAVE_GONE_ROOM_ACTION = { text: '返回大厅', onPress: leaveGoneRoom } as const;
