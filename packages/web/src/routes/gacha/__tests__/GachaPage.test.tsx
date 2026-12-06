/**
 * Card-pack page: query states never present missing data as a confirmed zero balance, the keys
 * offer what the chosen pool holds, and a run of packs requests, fails and recovers as one flow.
 */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';

import { toast } from '@/components/AppToaster';
import type { User } from '@/contexts/AuthContext';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import type { PendingGachaOperation } from '@/features/gacha/services/GachaOperationStore';
import { GachaPage } from '@/routes/gacha/GachaPage';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'gacha-user', isAnonymous: false } as User }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({ useGachaStatusQuery: vi.fn() }));
vi.mock('@/features/gacha/queries/gachaMutations', () => ({
  useOpenPackMutation: () => ({ mutateAsync: openPack }),
  useReplayLegacyDrawMutation: () => ({ mutateAsync: replayLegacyDraw }),
  usePendingGachaOperation: () => ({
    pendingOperation: pending.operation,
    confirmRecovery: () => true,
  }),
}));
vi.mock('@/components/AppToaster', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));
vi.mock('@/scene/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.mock('@/features/gacha/pack/packSound', () => ({ playPackSound: vi.fn() }));
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: () => <span data-testid="resident-tile" />,
}));

const { openPack, replayLegacyDraw, pending } = vi.hoisted(() => {
  const pendingSlot: { operation: PendingGachaOperation | null } = { operation: null };
  return { openPack: vi.fn(), replayLegacyDraw: vi.fn(), pending: pendingSlot };
});
const refetch = vi.fn(() => Promise.resolve());
const status = { normalPacks: 3, goldenPacks: 1, shards: 13, unlockedCount: 4 };
const queryClient = new QueryClient();

function setQuery(data: typeof status | undefined, isError: boolean) {
  vi.mocked(useGachaStatusQuery).mockReturnValue({
    data,
    isError,
    isPending: data === undefined && !isError,
    isFetching: false,
    fetchStatus: 'idle',
    refetch,
  } as unknown as ReturnType<typeof useGachaStatusQuery>);
}

function page() {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/gacha']}>
        <Routes>
          <Route path="/gacha/:roomCode?" element={<GachaPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  pending.operation = null;
  requests.length = 0;
  openPack.mockImplementation(deferredRequest);
  replayLegacyDraw.mockImplementation(deferredRequest);
  // jsdom has no Web Animations or pointer capture: each animation finishes at once.
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.animate = vi.fn(
    () =>
      ({
        cancel: vi.fn(),
        finish: vi.fn(),
        finished: Promise.resolve(),
        onfinish: null,
      }) as unknown as Animation,
  );
});

function card(): GachaCard {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === 'common');
  if (item === undefined) throw new Error('no common avatar');
  return {
    rarity: 'common',
    rewardType: item.type,
    rewardId: item.id,
    isNew: true,
    isDuplicate: false,
    isPityTriggered: false,
    shardsAwarded: 0,
  };
}

function opened(packId: string, normalPacks: number): GachaOpenResponse {
  return {
    packId,
    packType: 'normal',
    cards: Array.from({ length: 5 }, card),
    totalShardsAwarded: 0,
    remaining: { normalPacks, goldenPacks: 1 },
  };
}

interface Deferred {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/** Every mutateAsync the page made, in order, still waiting to be settled by the test. */
const requests: Deferred[] = [];

function deferredRequest(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    requests.push({ resolve, reject });
  });
}

/** The `call`-th (0-based) request the page made. */
function request(call: number): Deferred {
  const made = requests[call];
  if (made === undefined) throw new Error(`request ${call} was not made`);
  return made;
}

async function tearAndLand() {
  await userEvent.click(await screen.findByRole('button', { name: /^打开卡包/ }));
}

describe('GachaPage query states', () => {
  it('shows a retry action without balances when the initial read fails', async () => {
    setQuery(undefined, true);
    const view = render(page());

    expect(screen.getByText('资产读取失败，请重试')).toBeInTheDocument();
    expect(screen.queryByText('碎片')).toBeNull();
    expect(screen.queryByRole('button', { name: '开 1 包' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '重新读取' }));
    expect(refetch).toHaveBeenCalledTimes(1);

    setQuery(status, false);
    view.rerender(page());
    expect(screen.queryByText('资产读取失败，请重试')).toBeNull();
    expect(screen.getByText('13')).toBeInTheDocument();
  });

  it('labels cached balances when a refresh fails', () => {
    setQuery(status, true);
    render(page());

    expect(screen.getByText('刷新失败，当前显示上次读取的资产')).toBeInTheDocument();
    expect(screen.getByText('13')).toBeInTheDocument();
  });

  it('renders a confirmed empty pool as its empty state, without keys or an error', () => {
    setQuery({ ...status, normalPacks: 0, goldenPacks: 0, shards: 0 }, false);
    render(page());

    expect(screen.getByText('碎片')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.gachaEmpty)).toHaveTextContent('暂无普通卡包');
    expect(screen.queryByRole('button', { name: '开 1 包' })).toBeNull();
    expect(screen.queryByRole('button', { name: /连开/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '重新读取' })).toBeNull();
  });

  it('offers 连开 only with two or more packs in the chosen pool', async () => {
    setQuery(status, false);
    render(page());

    expect(screen.getByRole('heading', { name: '卡包' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开 1 包' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '连开 3 包' })).toBeEnabled();

    await userEvent.click(screen.getByRole('tab', { name: /黄金卡包/ }));
    expect(screen.getByRole('button', { name: '开 1 包' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /连开/ })).toBeNull();
  });

  it('opens one pack per request from 开 1 包', async () => {
    setQuery(status, false);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    expect(openPack).toHaveBeenCalledTimes(1);
    expect(openPack).toHaveBeenCalledWith('normal');
  });

  it('keeps the pressed key busy and the other page keys held while its request runs', async () => {
    setQuery(status, true);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    const pressed = screen.getByRole('button', { name: '开 1 包', hidden: true });
    expect(pressed).toHaveAttribute('aria-busy', 'true');
    expect(pressed).toHaveAttribute('aria-disabled', 'true');
    expect(pressed).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '连开 3 包', hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重新读取', hidden: true })).toBeDisabled();
    for (const tab of screen.getAllByRole('tab', { hidden: true })) expect(tab).toBeDisabled();

    await act(async () => request(0).reject(new Error('rejected')));
    for (const tab of screen.getAllByRole('tab', { hidden: true })) expect(tab).toBeEnabled();
  });
});

describe('GachaPage pack runs', () => {
  it('keeps the pool tabs held while a pack is being opened, after its request has ended', async () => {
    setQuery(status, true);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    await act(async () => request(0).resolve(opened('pack-1', 2)));

    expect(await screen.findByTestId(TESTIDS.gachaPackReveal)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新读取', hidden: true })).toBeEnabled();
    for (const tab of screen.getAllByRole('tab', { hidden: true })) expect(tab).toBeDisabled();
  });

  it('requests the next pack only when 下一包 is pressed', async () => {
    setQuery(status, false);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '连开 3 包' }));
    expect(openPack).toHaveBeenCalledTimes(1);
    await act(async () => request(0).resolve(opened('pack-1', 2)));
    await tearAndLand();

    await userEvent.click(await screen.findByRole('button', { name: '下一包 · 剩 2' }));
    expect(openPack).toHaveBeenCalledTimes(2);
    expect(openPack).toHaveBeenLastCalledWith('normal');
  });

  it('ends the run with the packs already opened when a later request fails', async () => {
    setQuery(status, false);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '连开 3 包' }));
    await act(async () => request(0).resolve(opened('pack-1', 2)));
    await tearAndLand();
    await userEvent.click(await screen.findByRole('button', { name: '下一包 · 剩 2' }));
    await act(async () => request(1).reject(new Error('network down')));

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: '查看刚才的卡包' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId(TESTIDS.gachaPackReveal)).toBeNull());
    expect(openPack).toHaveBeenCalledTimes(2);
  });

  it('shows a replayed ticket-era draw in the summary', async () => {
    pending.operation = {
      userId: 'gacha-user',
      idempotencyKey: '00000000-0000-4000-8000-000000000000',
      createdAtMs: 0,
      request: { operation: 'draw', drawType: 'normal', count: 10 },
    };
    setQuery(status, false);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '恢复待确认操作' }));
    expect(replayLegacyDraw).toHaveBeenCalledTimes(1);
    await act(async () =>
      request(0).resolve({
        kind: 'replayed',
        response: {
          results: Array.from({ length: 10 }, card),
          totalShardsAwarded: 0,
          remaining: { normalDraws: 0, goldenDraws: 0 },
        },
      }),
    );

    expect(await screen.findByTestId(TESTIDS.gachaPackSummary)).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.gachaPackReveal)).toBeNull();
  });

  it('tells the player when a ticket-era draw expired into packs', async () => {
    pending.operation = {
      userId: 'gacha-user',
      idempotencyKey: '00000000-0000-4000-8000-000000000000',
      createdAtMs: 0,
      request: { operation: 'draw', drawType: 'golden', count: 1 },
    };
    setQuery(status, false);
    render(page());

    await userEvent.click(screen.getByRole('button', { name: '恢复待确认操作' }));
    await act(async () => request(0).resolve({ kind: 'expired' }));

    expect(toast.info).toHaveBeenCalledWith('上次的抽奖没有完成，券已经换成卡包');
    expect(screen.queryByTestId(TESTIDS.gachaPackSummary)).toBeNull();
  });
});
