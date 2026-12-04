import { describe, expect, it } from 'vitest';

import {
  COMMAND_IN_FLIGHT_REASON,
  resolveCommandActionState,
  type RoomAction,
  type RoomActionState,
  type RoomPlayerAction,
} from '../RoomAction';
import type { RoomHostTask } from '../RoomHostManagement';

describe('resolveCommandActionState', () => {
  const ready: RoomActionState = { kind: 'ready', onPress: () => undefined };

  it('preserves the idle state when no command is submitting', () => {
    expect(
      resolveCommandActionState({
        key: 'start',
        isSubmitting: false,
        pendingActionKey: null,
        whenIdle: ready,
      }),
    ).toBe(ready);
  });

  it('marks only the submitted action busy and blocks a different action with the shared reason', () => {
    const submission = {
      isSubmitting: true,
      pendingActionKey: 'start',
      whenIdle: ready,
    } as const;

    expect(resolveCommandActionState({ ...submission, key: 'start' })).toEqual({
      kind: 'busy',
    });
    expect(resolveCommandActionState({ ...submission, key: 'restart' })).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });
});

describe('room action types (A2: invalid combinations do not compile)', () => {
  const ready: RoomActionState = { kind: 'ready', onPress: () => undefined };

  it('requires a confirmation on a destructive action', () => {
    // @ts-expect-error a danger action is the entry to a confirmed step
    const unconfirmed: RoomAction = {
      key: 'clear',
      label: '清空座位',
      category: 'danger',
      state: ready,
    };
    const confirmed: RoomAction = {
      key: 'clear',
      label: '清空座位',
      category: 'danger',
      confirmation: { title: '清空座位？', tone: 'danger' },
      state: ready,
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
      state: ready,
    };
    expect(unweighed.key).toBe('skip');
  });

  it('requires a choice task to name at least one secondary move', () => {
    const empty: RoomHostTask = {
      kind: 'choice',
      primaryKey: 'review',
      // @ts-expect-error a choice with no other move is an action task
      secondaryKeys: [],
    };
    expect(empty.kind).toBe('choice');
  });
});
