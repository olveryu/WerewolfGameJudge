/**
 * useRoomModals: the review-access grant picker and the last-night-info
 * confirmation chain. The review itself (confirmation, dialog, image
 * share) is the shared useRoomReview and is tested with the platform.
 */

import { act, renderHook } from '@testing-library/react';

import { useRoomModals } from '@/games/werewolf/room/hooks/useRoomModals';
import { showAlertWithGeneration } from '@/utils/alert';

vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showAlert: vi.fn(),
  showAlertWithGeneration: vi.fn(),
}));

const mockShowAlertWithGeneration = vi.mocked(showAlertWithGeneration);

function createDeps(
  overrides: Partial<Parameters<typeof useRoomModals>[0]> = {},
): Parameters<typeof useRoomModals>[0] {
  return {
    gameSequence: 0,
    getLastNightInfo: () => '',
    grantReviewAccess: async () => {
      throw new Error('Unexpected review grant');
    },
    onLastNightInfoConfirmed: async () => true,
    ...overrides,
  };
}

describe('useRoomModals review-access grant picker', () => {
  it('opens and closes the picker', () => {
    const { result } = renderHook(() => useRoomModals(createDeps()));
    expect(result.current.isGrantVisible).toBe(false);

    act(() => result.current.openGrant());
    expect(result.current.isGrantVisible).toBe(true);

    act(() => result.current.closeGrant());
    expect(result.current.isGrantVisible).toBe(false);
  });

  it('closes the picker once the grant is committed, and keeps it open when it is not', async () => {
    const grantReviewAccess = vi
      .fn<(seats: readonly number[]) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { result } = renderHook(() => useRoomModals(createDeps({ grantReviewAccess })));
    act(() => result.current.openGrant());

    await act(() => result.current.grantKey([2]).action());
    expect(grantReviewAccess).toHaveBeenLastCalledWith([2], 'werewolf-review-share');
    expect(result.current.isGrantVisible).toBe(true);

    await act(() => result.current.grantKey([2, 4]).action());
    expect(result.current.isGrantVisible).toBe(false);
  });

  it('belongs to the game it opened in: a new game hides it', () => {
    const { result, rerender } = renderHook(
      (props: { readonly gameSequence: number }) => useRoomModals(createDeps(props)),
      { initialProps: { gameSequence: 3 } },
    );
    act(() => result.current.openGrant());
    expect(result.current.isGrantVisible).toBe(true);

    rerender({ gameSequence: 4 });
    expect(result.current.isGrantVisible).toBe(false);
  });

  it('does not close a picker reopened in a newer game when an older grant commits', async () => {
    let commit: (value: boolean) => void = () => undefined;
    const grantReviewAccess = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          commit = resolve;
        }),
    );
    const { result, rerender } = renderHook(
      (props: { readonly gameSequence: number }) =>
        useRoomModals(createDeps({ ...props, grantReviewAccess })),
      { initialProps: { gameSequence: 1 } },
    );
    act(() => result.current.openGrant());
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.grantKey([0]).action();
    });

    rerender({ gameSequence: 2 });
    act(() => result.current.openGrant());
    await act(async () => {
      commit(true);
      await pending;
    });
    expect(result.current.isGrantVisible).toBe(true);
  });
});

// The question before viewing is declared on the host action and asked by the surface showing it;
// these hooks show the content once the viewer has agreed.
describe('useRoomModals last-night info', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('completes the flow only after the info has been viewed and acknowledged', () => {
    const onLastNightInfoConfirmed = vi.fn(async () => true);
    const deps = createDeps({
      getLastNightInfo: () => '昨夜平安夜',
      onLastNightInfoConfirmed,
    });
    const { result } = renderHook(() => useRoomModals(deps));

    // The view settles only when 知道了 is pressed: open it synchronously, settle it below.
    act(() => {
      void result.current.showLastNightInfo('last-night-info');
    });

    expect(onLastNightInfoConfirmed).not.toHaveBeenCalled();
    expect(mockShowAlertWithGeneration).toHaveBeenCalledWith(
      '昨夜信息',
      '昨夜平安夜',
      expect.anything(),
    );
    const infoCall = mockShowAlertWithGeneration.mock.calls.find((call) => call[0] === '昨夜信息');
    act(() => {
      const acknowledge = infoCall?.[2]?.confirm;
      expect(acknowledge?.label).toBe('知道了');
      acknowledge?.onPress();
    });
    expect(onLastNightInfoConfirmed).toHaveBeenCalledExactlyOnceWith('last-night-info');
  });

  it('reveals another announcement independently without acknowledging deaths', () => {
    const onLastNightInfoConfirmed = vi.fn(async () => true);
    const deps = createDeps({ onLastNightInfoConfirmed });
    const { result } = renderHook(() => useRoomModals(deps));

    act(() =>
      result.current.showAnnouncement({
        key: 'crow',
        title: '乌鸦信息',
        timing: 'exileVote',
        timingLabel: '放逐投票时公布',
        message: '3号被诅咒（放逐+1票）',
      }),
    );
    expect(onLastNightInfoConfirmed).not.toHaveBeenCalled();
    expect(mockShowAlertWithGeneration).toHaveBeenCalledWith(
      '乌鸦信息',
      '3号被诅咒（放逐+1票）',
      expect.anything(),
    );
  });
});
