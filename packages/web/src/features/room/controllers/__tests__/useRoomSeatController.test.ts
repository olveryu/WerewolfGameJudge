import { act, renderHook, waitFor } from '@testing-library/react';
import type { MockedFunction } from 'vitest';

import { RoomOperationConflictError } from '@/features/room/controllers/roomOperationConflict';
import { useRoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
} from '@/test-utils/roomCommand';
import { showErrorToast, showNoticeToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

const mockShowErrorToast = showErrorToast as MockedFunction<typeof showErrorToast>;
const mockShowNoticeToast = showNoticeToast as MockedFunction<typeof showNoticeToast>;
const state = testRoomState('werewolf');

function createSuccess(): Promise<DispatchOutcome<typeof state>> {
  return Promise.resolve(successfulRoomCommand(state, 'seat-success'));
}

describe('useRoomSeatController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps take and move as distinct intents while using one atomic take command', async () => {
    const takeSeat = vi.fn(createSuccess);
    const { result, rerender } = renderHook(
      ({ currentSeat }: { currentSeat: number | null }) =>
        useRoomSeatController({ currentSeat, takeSeat }),
      { initialProps: { currentSeat: null as number | null } },
    );

    act(() => result.current.requestTakeSeat(2));
    expect(result.current.pendingAction).toEqual({ kind: 'take', toSeat: 2 });
    await act(async () => result.current.confirm());
    expect(takeSeat).toHaveBeenLastCalledWith(2);

    rerender({ currentSeat: 2 });
    act(() => result.current.requestMoveSeat(5));
    expect(result.current.pendingAction).toEqual({ kind: 'move', fromSeat: 2, toSeat: 5 });
    await act(async () => result.current.confirm());
    expect(takeSeat).toHaveBeenLastCalledWith(5);
  });

  it('fails fast on a second confirm press, naming the in-flight seat action', async () => {
    let resolveTake!: (outcome: DispatchOutcome<typeof state>) => void;
    const takeSeat = vi.fn(
      () =>
        new Promise<DispatchOutcome<typeof state>>((resolve) => {
          resolveTake = resolve;
        }),
    );
    const { result } = renderHook(() => useRoomSeatController({ currentSeat: null, takeSeat }));
    act(() => result.current.requestTakeSeat(3));
    // Both presses land on the same rendered confirm modal.
    const { confirm } = result.current;
    let first!: Promise<void>;
    act(() => {
      first = confirm();
    });

    const second = confirm();
    await expect(second).rejects.toThrow(RoomOperationConflictError);
    await expect(second).rejects.toThrow(
      'Room operation "入座" (actionKey take) is in progress while requesting "入座"',
    );

    await act(async () => {
      resolveTake(successfulRoomCommand(state, 'take-done'));
      await first;
    });
    expect(takeSeat).toHaveBeenCalledTimes(1);
    expect(result.current.isSubmitting).toBe(false);
  });

  it('fails fast for impossible seat intents', async () => {
    const takeSeat = vi.fn(createSuccess);
    const { result } = renderHook(() => useRoomSeatController({ currentSeat: null, takeSeat }));

    expect(() => result.current.requestMoveSeat(1)).toThrow('while unseated');
    await expect(result.current.confirm()).rejects.toThrow('while controller is idle');
  });

  it('closes the modal and reports an authoritative rejection as a notice', async () => {
    const takeSeat = vi.fn(async () =>
      rejectedRoomCommand<typeof state>('seat_taken', 'seat-command-1'),
    );
    const { result } = renderHook(() => useRoomSeatController({ currentSeat: null, takeSeat }));

    act(() => result.current.requestTakeSeat(4));
    await act(async () => result.current.confirm());
    await waitFor(() => expect(result.current.pendingAction).toBeNull());
    expect(mockShowNoticeToast).toHaveBeenCalledWith(
      '入座失败',
      '5号座位已被占用，请选择其他位置。',
    );
    expect(mockShowErrorToast).not.toHaveBeenCalled();
  });
});
