/** Assertions tying a game's viewing-phase host wait line to the begin key it waits on. */

import { expect } from 'vitest';

import type { RoomHostAction } from '@/features/room/model/RoomAction';

import { roomKeyState } from './keyGroup';

/** The count form every begin gate's not-all-viewed reason takes (viewedProgressReason). */
const BEGIN_REASON = /^\d+\/\d+ 位玩家已查看(.+)，等待剩余玩家$/;

export interface ViewingProgressPoint {
  /** The host's status-bar message at this progress point. */
  readonly hostLine: string | null;
  /** The host's begin key at the same progress point. */
  readonly begin: RoomHostAction;
}

/**
 * At every progress point the host line waits exactly while the begin key is blocked, and names
 * what the key's reason counts. Returns that noun, so the caller can hold the begin key's
 * confirmation to it as well.
 */
export function expectHostLineFollowsBeginKey(points: readonly ViewingProgressPoint[]): string {
  let viewedNoun: string | null = null;
  for (const [index, { hostLine, begin }] of points.entries()) {
    const state = roomKeyState(begin);
    if (state.kind !== 'blocked') {
      expect(hostLine, `point ${index}: begin key ${state.kind}`).toBeNull();
      continue;
    }
    const noun = BEGIN_REASON.exec(state.reason ?? '')?.[1];
    if (noun === undefined) {
      throw new Error(`point ${index}: begin key reason is not a viewing count: ${state.reason}`);
    }
    expect(hostLine, `point ${index}: begin key blocked by "${state.reason}"`).toBe(
      `等待全员查看${noun}`,
    );
    viewedNoun = noun;
  }
  if (viewedNoun === null) throw new Error('No progress point had a blocked begin key');
  return viewedNoun;
}
