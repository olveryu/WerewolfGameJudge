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
  /** The host's bot mark (mark-bots-viewed) at the same point; undefined when the sheet has none. */
  readonly botMark: RoomHostAction | undefined;
}

/** The form every bot mark's confirmation body takes (buildMarkBotsViewedAction). */
const BOT_MARK_BODY = /^将标记所有未查看(.+)的机器人。$/;

export interface HostLineExpectations {
  /**
   * 'shown': the fixture has unviewed bots, so at least one point must carry the bot mark and each
   * one must name the same noun. 'none': no point may carry it.
   */
  readonly botMark: 'shown' | 'none';
}

/**
 * At every progress point the host line waits exactly while the begin key is blocked, and names
 * what the key's reason counts; the bot mark names the same noun. The points must include both a
 * blocked and an open begin key, and every point must come after the host has viewed their own
 * card (or the host holds no seat): before that the host's line prompts them to view, not to wait.
 * Returns that noun, so the caller can hold the begin key's confirmation to it as well.
 */
export function expectHostLineFollowsBeginKey(
  points: readonly ViewingProgressPoint[],
  expectations: HostLineExpectations,
): string {
  let viewedNoun: string | null = null;
  let sawOpen = false;
  for (const [index, { hostLine, begin }] of points.entries()) {
    const state = roomKeyState(begin);
    if (state.kind === 'ready') {
      expect(hostLine, `point ${index}: begin key ready`).toBeNull();
      sawOpen = true;
      continue;
    }
    if (state.kind !== 'blocked') {
      throw new Error(`point ${index}: begin key is ${state.kind}, expected ready or blocked`);
    }
    const noun = BEGIN_REASON.exec(state.reason ?? '')?.[1];
    if (noun === undefined) {
      throw new Error(`point ${index}: begin key reason is not a viewing count: ${state.reason}`);
    }
    expect(hostLine, `point ${index}: begin key blocked by "${state.reason}"`).toBe(
      `等待全员查看${noun}`,
    );
    if (viewedNoun !== null && viewedNoun !== noun) {
      throw new Error(
        `point ${index}: begin key counts ${noun}, earlier points counted ${viewedNoun}`,
      );
    }
    viewedNoun = noun;
  }
  if (viewedNoun === null) throw new Error('No progress point had a blocked begin key');
  if (!sawOpen) {
    throw new Error(
      `No progress point had an open begin key (${points.length} points, all blocked on ${viewedNoun})`,
    );
  }
  const botMarks = points.flatMap(({ botMark }, index) =>
    botMark === undefined ? [] : [{ index, botMark }],
  );
  if (expectations.botMark === 'none') {
    expect(
      botMarks.map(({ index }) => index),
      'points carrying a bot mark',
    ).toEqual([]);
  } else {
    if (botMarks.length === 0) {
      throw new Error(`No progress point carried the bot mark (${points.length} points)`);
    }
    for (const { index, botMark } of botMarks) {
      const body = botMark.confirmation?.body;
      const noun = BOT_MARK_BODY.exec(body ?? '')?.[1];
      if (noun === undefined) {
        throw new Error(`point ${index}: bot mark body does not name a viewed noun: ${body}`);
      }
      expect(noun, `point ${index}: bot mark body "${body}"`).toBe(viewedNoun);
    }
  }
  return viewedNoun;
}
