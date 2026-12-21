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
  it('ignores optional actions, deduplicates renders and records only safe state transitions', () => {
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
    expect(vi.mocked(recordRoomEvent).mock.calls).toEqual([
      [context, { type: 'room.action.ready', revision: 7 }],
      [context, { type: 'room.action.blocked', revision: 7, reason: 'disabled' }],
      [context, { type: 'room.action.ready', revision: 7 }],
    ]);
  });
});
