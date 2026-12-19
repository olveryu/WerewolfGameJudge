/** Auto-share lifecycle and its integration with the real room share controller. */

import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';

import { createRoomEntryReason } from '@/features/room/model/RoomUiModule';

import { useAutoShowRoomShareQr } from '../useAutoShowRoomShareQr';
import { useRoomPresentationController } from '../useRoomPresentationController';

vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));

vi.mock('../useRoomTitleActions', () => ({
  useRoomTitleActions: () => ({ handleTitlePress: vi.fn(), handleTitleLongPress: vi.fn() }),
}));

describe('useAutoShowRoomShareQr', () => {
  it('opens the share sheet once for a host who created the room', () => {
    const openShare = vi.fn();
    const entryReason = createRoomEntryReason();
    const { rerender } = renderHook(
      (props: { isHost: boolean }) =>
        useAutoShowRoomShareQr({ isHost: props.isHost, entryReason, openShare }),
      { initialProps: { isHost: true }, wrapper: StrictMode },
    );
    expect(openShare).toHaveBeenCalledTimes(1);
    rerender({ isHost: true });
    rerender({ isHost: false });
    rerender({ isHost: true });
    expect(openShare).toHaveBeenCalledTimes(1);
  });

  it('never opens for non-hosts or non-created entries', () => {
    const openShare = vi.fn();
    const entryReason = createRoomEntryReason();
    renderHook(() => useAutoShowRoomShareQr({ isHost: false, entryReason, openShare }));
    renderHook(() => useAutoShowRoomShareQr({ isHost: true, entryReason: null, openShare }));
    expect(openShare).not.toHaveBeenCalled();
  });

  it('opens when the viewer becomes host after creation entry', () => {
    const openShare = vi.fn();
    const entryReason = createRoomEntryReason();
    const { rerender } = renderHook(
      (props: { isHost: boolean }) =>
        useAutoShowRoomShareQr({ isHost: props.isHost, entryReason, openShare }),
      { initialProps: { isHost: false } },
    );
    expect(openShare).not.toHaveBeenCalled();
    rerender({ isHost: true });
    expect(openShare).toHaveBeenCalledTimes(1);
  });
});

describe('useRoomPresentationController', () => {
  it('auto-opens the real share controller only once and preserves manual dismissal', () => {
    const entryReason = createRoomEntryReason();
    const { result, rerender } = renderHook(
      ({ isHost }: { isHost: boolean }) =>
        useRoomPresentationController({
          roomCode: '2345',
          gameDisplayName: '阿瓦隆',
          isHost,
          entryReason,
        }),
      { initialProps: { isHost: false } },
    );
    expect(result.current.share.isVisible).toBe(false);
    expect(result.current.share.roomCode).toBe('2345');

    rerender({ isHost: true });
    expect(result.current.share.isVisible).toBe(true);
    act(() => result.current.share.close());
    expect(result.current.share.isVisible).toBe(false);

    rerender({ isHost: false });
    rerender({ isHost: true });
    expect(result.current.share.isVisible).toBe(false);
    act(() => result.current.share.open());
    expect(result.current.share.isVisible).toBe(true);
  });
});
