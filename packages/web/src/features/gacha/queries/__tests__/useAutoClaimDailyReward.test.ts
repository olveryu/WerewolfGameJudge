/** Daily rewards follow account lifecycle without requiring a Home screen mount. */
import { act, renderHook } from '@testing-library/react';

import { toast } from '@/components/AppToaster';
import type { DailyRewardResponse } from '@/features/gacha/services/gachaApi';

import { useAutoClaimDailyReward } from '../useAutoClaimDailyReward';

let mockUserId: string | null = 'first';
let mockWaitMs: number | undefined = 0;
let mockUpdatedAt = 0;
let mockFetching = false;
const mockRefetch = vi.fn();
let mockSession: { userId: string } | null = { userId: 'first' };
const mockAuthService = { getAuthSession: () => mockSession };
const mockClaim = vi.fn<
  (
    variables: { userId: string },
    callbacks: {
      onSuccess: (data: DailyRewardResponse) => void;
      onError: (error: Error) => void;
    },
  ) => void
>();
vi.mock('@/components/AppToaster', () => ({ toast: { arrival: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: mockUserId === null ? null : { id: mockUserId } }),
}));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ authService: mockAuthService }),
}));
vi.mock('@/features/auth/queries/useAuthenticatedQuery', () => ({
  useAuthenticatedQuery: () => ({
    data: { waitMs: mockWaitMs },
    dataUpdatedAt: mockUpdatedAt,
    isFetching: mockFetching,
    refetch: mockRefetch,
  }),
}));
vi.mock('@tanstack/react-query', () => ({
  queryOptions: (options: unknown) => options,
  useQueryClient: () => ({}),
  useMutation: () => ({ mutate: mockClaim, isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockWaitMs = 0;
  mockUpdatedAt = Date.now();
  mockFetching = false;
  mockUserId = 'first';
  mockSession = { userId: 'first' };
});

function setVisible(visible: boolean) {
  act(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('counts hidden time but waits for a foreground recheck and a settled response', async () => {
  vi.useFakeTimers();
  mockWaitMs = 100;
  mockUpdatedAt = Date.now();
  const { rerender, unmount } = renderHook(useAutoClaimDailyReward);
  await act(() => vi.advanceTimersByTimeAsync(40));
  setVisible(false);
  await act(() => vi.advanceTimersByTimeAsync(120));
  expect(mockRefetch).not.toHaveBeenCalled();
  setVisible(true);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(mockRefetch).toHaveBeenCalledOnce();
  expect(mockClaim).not.toHaveBeenCalled();
  mockFetching = true;
  setVisible(false);
  mockWaitMs = 0;
  rerender();
  setVisible(true);
  expect(mockClaim).not.toHaveBeenCalled();
  mockFetching = false;
  rerender();
  setVisible(false);
  setVisible(true);
  expect(mockClaim).toHaveBeenCalledOnce();
  unmount();
});

it('does not post when a foreground recheck finishes after the page hides', () => {
  mockFetching = true;
  const { rerender, unmount } = renderHook(useAutoClaimDailyReward);
  setVisible(false);
  mockFetching = false;
  rerender();
  expect(mockClaim).not.toHaveBeenCalled();
  setVisible(true);
  expect(mockClaim).toHaveBeenCalledOnce();
  unmount();
});

it.each([0, undefined])(
  'defers eligible and legacy responses (%s) across hidden account changes',
  (waitMs) => {
    setVisible(false);
    mockWaitMs = waitMs;
    const { rerender, unmount } = renderHook(useAutoClaimDailyReward);
    mockUserId = 'second';
    mockSession = { userId: 'second' };
    rerender();
    expect(mockClaim).not.toHaveBeenCalled();
    setVisible(true);
    expect(mockClaim).toHaveBeenCalledExactlyOnceWith(mockSession, expect.any(Object));
    unmount();
  },
);

it('rechecks on expiry and waits for the server to authorize an attempt', async () => {
  vi.useFakeTimers();
  try {
    mockWaitMs = 100;
    const { rerender, unmount } = renderHook(useAutoClaimDailyReward);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(mockRefetch).toHaveBeenCalledOnce();
    expect(mockClaim).not.toHaveBeenCalled();
    mockWaitMs = 0;
    rerender();
    expect(mockClaim).toHaveBeenCalledOnce();
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('claims once without Home and ignores a late response from the previous account', () => {
  const { rerender } = renderHook(useAutoClaimDailyReward);
  rerender();
  expect(mockClaim).toHaveBeenCalledTimes(1);
  const first = mockClaim.mock.calls[0]![1];
  mockUserId = 'second';
  mockSession = { userId: 'second' };
  rerender();
  expect(mockClaim).toHaveBeenCalledTimes(2);
  act(() => first.onSuccess({ claimed: true, normalPacksAdded: 1 }));
  expect(toast.arrival).not.toHaveBeenCalled();
});

it('raises the reward as an arrival notice for the session that claimed it', () => {
  renderHook(useAutoClaimDailyReward);
  const claimed = mockClaim.mock.calls[0]![1];
  act(() => claimed.onSuccess({ claimed: true, normalPacksAdded: 1 }));
  expect(toast.arrival).toHaveBeenCalledExactlyOnceWith('success', '每日登录奖励', {
    description: '获得 1 个普通卡包',
  });
});

it('permits a new login session after logout without claiming while logged out', () => {
  const { rerender } = renderHook(useAutoClaimDailyReward);
  mockUserId = null;
  mockSession = null;
  rerender();
  expect(mockClaim).toHaveBeenCalledTimes(1);
  mockUserId = 'first';
  mockSession = { userId: 'first' };
  rerender();
  expect(mockClaim).toHaveBeenCalledTimes(2);
});
