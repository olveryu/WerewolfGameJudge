/**
 * useRoomModals: the review-access grant picker and the last-night-info
 * confirmation chain. The review itself (confirmation, dialog, image
 * share) is the shared useRoomReview and is tested with the platform.
 */

import { act, renderHook } from '@testing-library/react';

import { useRoomModals } from '@/games/werewolf/room/hooks/useRoomModals';
import { ACKNOWLEDGE_KEYS, showAlertWithGeneration } from '@/utils/alert';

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

  function infoAcknowledgement() {
    const infoCall = mockShowAlertWithGeneration.mock.calls.find((call) => call[0] === '昨夜信息');
    expect(infoCall?.[1]).toBe('昨夜平安夜');
    return infoCall?.[2];
  }

  it('asks by showing the info; its 知道了 runs the key and nothing before it', () => {
    const { result } = renderHook(() =>
      useRoomModals(createDeps({ getLastNightInfo: () => '昨夜平安夜' })),
    );
    const run = vi.fn();

    act(() => result.current.askLastNightInfo(run));
    expect(run).not.toHaveBeenCalled();
    const keys = infoAcknowledgement();
    if (keys?.kind !== 'confirm') throw new Error('Expected the 知道了 key');
    expect(keys.confirm.label).toBe('知道了');
    act(() => keys.confirm.onPress());
    expect(run).toHaveBeenCalledOnce();
  });

  it('shows the confirmed info with an acknowledgement that only closes it', () => {
    const { result } = renderHook(() =>
      useRoomModals(createDeps({ getLastNightInfo: () => '昨夜平安夜' })),
    );

    act(() => result.current.showLastNightInfo());
    expect(infoAcknowledgement()).toBe(ACKNOWLEDGE_KEYS);
  });

  it('reveals another announcement independently', () => {
    const { result } = renderHook(() => useRoomModals(createDeps()));

    act(() =>
      result.current.showAnnouncement({
        key: 'crow',
        title: '乌鸦信息',
        timing: 'exileVote',
        timingLabel: '放逐投票时公布',
        message: '3号被诅咒（放逐+1票）',
      }),
    );
    expect(mockShowAlertWithGeneration).toHaveBeenCalledWith(
      '乌鸦信息',
      '3号被诅咒（放逐+1票）',
      ACKNOWLEDGE_KEYS,
      undefined,
      'book',
      undefined,
    );
  });
});
