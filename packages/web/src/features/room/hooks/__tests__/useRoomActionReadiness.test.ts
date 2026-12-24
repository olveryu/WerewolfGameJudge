import { renderHook } from '@testing-library/react';

import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';
import { testKeyGroup } from '@/test-utils/keyGroup';

import type { RoomPlayerAction } from '../../model/RoomAction';
import { useRoomActionReadiness } from '../useRoomActionReadiness';

vi.mock('@/platform/diagnostics/roomEvents', () => ({ recordRoomEvent: vi.fn() }));

const context = { roomCode: '1234', gameType: 'avalon', roomId: 'room-1' } as const;
const awaited: RoomPlayerAction = {
  audience: 'participant',
  category: 'player',
  standing: 'awaited',
  key: 'private-key',
  label: 'private-label',
  press: { kind: 'open', onPress: vi.fn() },
};

describe('useRoomActionReadiness', () => {
  it('distinguishes reading from resume and deduplicates unrelated revisions without logging the scope', () => {
    vi.mocked(recordRoomEvent).mockClear();
    const bindTask = vi.fn<(id: string | undefined) => void>();
    const { rerender, result } = renderHook(
      ({ revision, decision, reading }) =>
        useRoomActionReadiness(
          {
            roomCode: context.roomCode,
            gameType: context.gameType,
            commands: testKeyGroup(),
            playerActions: { message: null, progress: null, actions: [awaited], group: null },
          },
          context.roomId,
          revision,
          reading ? 'reading' : 'resume',
          decision,
          bindTask,
        ),
      { initialProps: { revision: 1, decision: 'private-first', reading: true } },
    );
    const first = bindTask.mock.calls.at(-1)?.[0];
    expect(first).toBeTruthy();
    rerender({ revision: 2, decision: 'private-first', reading: true });
    rerender({ revision: 3, decision: 'private-second', reading: true });
    rerender({ revision: 3, decision: 'private-second', reading: false });
    const second = bindTask.mock.calls.at(-1)?.[0];
    expect(second).not.toBe(first);
    result.current.report('guarded');
    const calls = vi.mocked(recordRoomEvent).mock.calls;
    expect(calls.filter(([, event]) => event.type === 'room.interaction.checkpoint')).toEqual([
      [
        context,
        { type: 'room.interaction.checkpoint', revision: 1, stage: 'reading', taskId: first },
      ],
      [
        context,
        { type: 'room.interaction.checkpoint', revision: 3, stage: 'reading', taskId: second },
      ],
      [
        context,
        { type: 'room.interaction.checkpoint', revision: 3, stage: 'resume', taskId: second },
      ],
      [
        context,
        { type: 'room.interaction.checkpoint', revision: 3, stage: 'guarded', taskId: second },
      ],
    ]);
    expect(JSON.stringify(calls)).not.toContain('private');
  });

  it('ignores optional actions, deduplicates renders and records only safe state transitions', () => {
    vi.mocked(recordRoomEvent).mockClear();
    const { rerender } = renderHook(
      (action: RoomPlayerAction) =>
        useRoomActionReadiness(
          {
            roomCode: context.roomCode,
            gameType: context.gameType,
            commands: testKeyGroup(),
            playerActions: { message: null, progress: null, actions: [action], group: null },
          },
          context.roomId,
          7,
        ),
      { initialProps: awaited },
    );
    rerender({ ...awaited });
    rerender({ ...awaited, press: { kind: 'blocked', reason: 'private-reason' } });
    rerender({ ...awaited, standing: 'available' });
    rerender({ ...awaited, standing: 'emphasized' });
    rerender(awaited);
    expect(vi.mocked(recordRoomEvent).mock.calls).toMatchObject([
      [context, { type: 'room.action.ready', revision: 7 }],
      [context, { type: 'room.action.blocked', revision: 7, reason: 'disabled' }],
      [context, { type: 'room.action.ready', revision: 7 }],
    ]);
  });
});
