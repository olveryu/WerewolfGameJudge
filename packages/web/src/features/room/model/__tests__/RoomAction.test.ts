import { describe, expect, it, vi } from 'vitest';

import { testKeyGroup } from '@/test-utils/keyGroup';

import { commandSubmitKey } from '../commandSubmitKey';
import {
  COMMAND_IN_FLIGHT_REASON,
  type RoomAction,
  type RoomKeyPress,
  type RoomPlayerAction,
} from '../RoomAction';
import type { RoomHostMove, RoomHostTask } from '../RoomHostManagement';
import { resolveRoomKeyState } from '../roomKeyState';

describe('resolveRoomKeyState (the one place a room key meets the room group)', () => {
  const submitKey = (key: string, submit: (actionKey: string) => Promise<unknown>) =>
    ({ kind: 'submit', submit: commandSubmitKey(key, key, submit) }) as const;

  it('hands its own key to the idle press as the actionKey to submit with', () => {
    const submit = vi.fn(() => Promise.resolve());
    const state = resolveRoomKeyState(testKeyGroup(), submitKey('start', submit));
    if (state.kind !== 'ready') throw new Error('[TEST] expected a ready key');
    state.onPress();
    expect(submit).toHaveBeenCalledExactlyOnceWith('start');
  });

  it('keeps a business block whatever the room has in flight', () => {
    const blocked = { kind: 'blocked', reason: '座位尚未坐满' } as const;
    expect(resolveRoomKeyState(testKeyGroup(), blocked)).toBe(blocked);
    expect(
      resolveRoomKeyState(testKeyGroup({ inFlight: true, pendingKey: 'start' }), blocked),
    ).toBe(blocked);
  });

  it('marks only the submitted key busy, holds another submit key, and leaves an open key ready', () => {
    const group = testKeyGroup({ inFlight: true, pendingKey: 'start' });
    expect(resolveRoomKeyState(group, submitKey('start', vi.fn()))).toEqual({ kind: 'busy' });
    expect(resolveRoomKeyState(group, submitKey('restart', vi.fn()))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
    const onPress = vi.fn();
    expect(resolveRoomKeyState(group, { kind: 'open', onPress })).toEqual({
      kind: 'ready',
      onPress,
    });
  });
});

describe('room action types (A2: invalid combinations do not compile)', () => {
  const ready: RoomKeyPress = { kind: 'open', onPress: () => undefined };

  it('requires a confirmation on a destructive action', () => {
    // @ts-expect-error a danger action is the entry to a confirmed step
    const unconfirmed: RoomAction = {
      key: 'clear',
      label: '清空座位',
      category: 'danger',
      press: ready,
    };
    const confirmed: RoomAction = {
      key: 'clear',
      label: '清空座位',
      category: 'danger',
      confirmation: { title: '清空座位？', tone: 'danger' },
      press: ready,
    };
    expect([unconfirmed.key, confirmed.key]).toEqual(['clear', 'clear']);
  });

  it('requires a standing on a player action', () => {
    // @ts-expect-error what the game asks of the viewer is declared, never inferred
    const unweighed: RoomPlayerAction = {
      key: 'skip',
      label: '不用技能',
      category: 'player',
      audience: 'participant',
      press: ready,
    };
    expect(unweighed.key).toBe('skip');
  });

  it('requires a moves task to name at least one move, each with its standing', () => {
    const empty: RoomHostTask = {
      kind: 'moves',
      // @ts-expect-error a task with no move is no task
      moves: [],
    };
    expect(empty.kind).toBe('moves');
    // @ts-expect-error every move declares its standing
    const unweighed: RoomHostMove = { actionKey: 'restart' };
    expect(unweighed.actionKey).toBe('restart');
  });
});
