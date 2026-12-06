import { renderHook } from '@testing-library/react';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';

import { useRoomHostOperations } from '../useRoomHostOperations';

describe('useRoomHostOperations', () => {
  it('submits each seat operation under the actionKey its host key handed over', async () => {
    const clearSeats = vi.fn();
    const fillBots = vi.fn();
    const submitOperation = vi.fn(async () => true);
    const { result } = renderHook(() =>
      useRoomHostOperations({ clearSeats, fillBots, submitOperation }),
    );

    await result.current.requestClearSeats(HOST_ACTION_KEYS.clearSeats);
    await result.current.requestFillBots(HOST_ACTION_KEYS.fillBots);

    expect(submitOperation).toHaveBeenNthCalledWith(1, '清空座位', clearSeats, {
      actionKey: HOST_ACTION_KEYS.clearSeats,
    });
    expect(submitOperation).toHaveBeenNthCalledWith(2, '填充机器人', fillBots, {
      actionKey: HOST_ACTION_KEYS.fillBots,
    });
  });
});
