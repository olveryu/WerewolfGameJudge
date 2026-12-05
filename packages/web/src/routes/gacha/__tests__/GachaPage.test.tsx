/**
 * Card-pack page: query states never present missing data as a confirmed zero balance, and the
 * keys offer what the chosen pool holds.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';

import type { User } from '@/contexts/AuthContext';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import { GachaPage } from '@/routes/gacha/GachaPage';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'gacha-user', isAnonymous: false } as User }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({ useGachaStatusQuery: vi.fn() }));
vi.mock('@/features/gacha/queries/gachaMutations', () => ({
  useOpenPackMutation: () => ({ mutate: openPack, isPending: false }),
  useReplayLegacyDrawMutation: () => ({ mutate: vi.fn(), isPending: false }),
  usePendingGachaOperation: () => ({ pendingOperation: null, confirmRecovery: vi.fn() }),
}));
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: () => <span data-testid="resident-tile" />,
}));

const { openPack } = vi.hoisted(() => ({ openPack: vi.fn() }));
const refetch = vi.fn();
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
});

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
    expect(openPack).toHaveBeenCalledWith('normal', expect.anything());
  });
});
