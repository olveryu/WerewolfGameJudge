import { act, renderHook, waitFor } from '@testing-library/react';

import { RoomOperationConflictError } from '@/features/room/controllers/roomOperationConflict';
import { useRoomProfileController } from '@/features/room/controllers/useRoomProfileController';
import type { RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { successfulRoomCommand, testRoomState } from '@/test-utils/roomCommand';

const state = testRoomState('werewolf');

const otherPlayer: RoomProfileTarget = {
  seat: 4,
  occupant: { kind: 'human', userId: 'user-other' },
  rosterName: '其他玩家',
};

describe('useRoomProfileController', () => {
  it('derives self identity and submits profile leave directly without confirmation', async () => {
    const leaveSeat = vi.fn(async () => successfulRoomCommand(state, 'leave-self'));
    const { result } = renderHook(() =>
      useRoomProfileController({
        myUserId: 'user-self',
        kickSeat: async () => successfulRoomCommand(state, 'kick-self-unused'),
        leaveSeat,
      }),
    );

    act(() =>
      result.current.open({
        seat: 7,
        occupant: { kind: 'human', userId: 'user-self' },
        rosterName: '本人',
      }),
    );
    expect(result.current.selection?.isSelf).toBe(true);

    act(() => result.current.leaveSelf());
    expect(result.current.selection).toBeNull();
    await waitFor(() => expect(leaveSeat).toHaveBeenCalledTimes(1));
  });

  it('directly kicks the selected target without a confirmation branch', async () => {
    const kickSeat = vi.fn(async () => successfulRoomCommand(state, 'kick-other'));
    const { result } = renderHook(() =>
      useRoomProfileController({
        myUserId: 'user-self',
        kickSeat,
        leaveSeat: async () => successfulRoomCommand(state, 'leave-other-unused'),
      }),
    );

    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(otherPlayer.seat));

    expect(result.current.selection).toBeNull();
    await waitFor(() => expect(kickSeat).toHaveBeenCalledWith(otherPlayer.seat));
  });

  it('throws on a second card pressed while the first command is in flight, naming it', async () => {
    let resolveKick!: (outcome: DispatchOutcome<typeof state>) => void;
    const kickSeat = vi.fn(
      () =>
        new Promise<DispatchOutcome<typeof state>>((resolve) => {
          resolveKick = resolve;
        }),
    );
    const { result } = renderHook(() =>
      useRoomProfileController({
        myUserId: 'user-self',
        kickSeat,
        leaveSeat: async () => successfulRoomCommand(state, 'leave-unused'),
      }),
    );
    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(otherPlayer.seat));
    expect(result.current.selection).toBeNull();

    // The card closed on submit and nothing gates opening another one (the reachable path).
    const thirdPlayer: RoomProfileTarget = {
      seat: 5,
      occupant: { kind: 'human', userId: 'user-third' },
      rosterName: '第三位玩家',
    };
    act(() => result.current.open(thirdPlayer));
    const { kick } = result.current;
    const second = (): void => kick(thirdPlayer.seat);
    expect(second).toThrow(RoomOperationConflictError);
    expect(second).toThrow(
      'Room operation "移出" (actionKey kick) is in progress while requesting "移出"',
    );

    await waitFor(() => expect(kickSeat).toHaveBeenCalledTimes(1));
    await act(async () => {
      resolveKick(successfulRoomCommand(state, 'kick-done'));
      await Promise.resolve();
    });
  });

  it('fails fast when an action does not match the selected profile', () => {
    const { result } = renderHook(() =>
      useRoomProfileController({
        myUserId: 'user-self',
        kickSeat: async () => successfulRoomCommand(state, 'kick-mismatch-unused'),
        leaveSeat: async () => successfulRoomCommand(state, 'leave-mismatch-unused'),
      }),
    );

    act(() => result.current.open(otherPlayer));
    expect(() => result.current.kick(2)).toThrow('does not match kick seat');
    expect(() => result.current.leaveSelf()).toThrow('is not the current user');
  });

  it('opens a seatless human profile without permitting numbered-seat operations', () => {
    const { result } = renderHook(() => useRoomProfileController({ myUserId: 'user-self' }));
    act(() =>
      result.current.open({
        seat: null,
        occupant: { kind: 'human', userId: 'user-self' },
        rosterName: '本人',
      }),
    );
    expect(result.current.selection?.isSelf).toBe(true);
    expect(() => result.current.leaveSelf()).toThrow('Cannot leave a numbered seat');
    expect(() => result.current.kick(0)).toThrow('does not match kick seat');
  });
});
