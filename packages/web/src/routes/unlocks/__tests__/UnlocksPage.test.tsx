/** Unlocks: own collection, guest free items, another player's collection and the load error. */
import {
  AVATAR_IDS,
  FREE_AVATAR_IDS,
  NAME_STYLE_IDS,
} from '@game-judge/game-engine/product/rewards';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import type { User } from '@/contexts/AuthContext';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { NAME_STYLE_NAMES } from '@/features/product/model/cosmeticNames';
import { UnlocksPage } from '@/routes/unlocks/UnlocksPage';
import { pickSelectOption, selectedText } from '@/test-utils/select';

const mocks = vi.hoisted(() => ({
  auth: { user: null as User | null, loading: false },
  stats: {
    data: undefined as { unlockedItems: readonly string[] } | undefined,
    isError: false,
    isFetching: false,
    refetch: vi.fn(() => Promise.resolve()),
  },
  fetchUserUnlocks: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: () => mocks.auth }));
vi.mock('@/features/account/queries/useUserStatsQuery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/account/queries/useUserStatsQuery')>()),
  useUserStatsQuery: () => mocks.stats,
}));
vi.mock('@/features/account/services/accountApi', () => ({
  fetchUserUnlocks: mocks.fetchUserUnlocks,
}));
// Stills load their SVG and baked images; RewardStill's own tests cover them.
vi.mock('@/features/product/components/RewardStill', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/product/components/RewardStill')>()),
  RewardStill: () => <span data-testid="reward-still" />,
}));

const REGISTERED_USER = { id: 'user-1', isAnonymous: false } as User;
const UNLOCKED_NAME_STYLE = NAME_STYLE_IDS[0];

/** Renders inside an awaited `act` so the page's `use()` of the product UI settles. */
async function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/unlocks/:roomCode?', element: <UnlocksPage /> },
      { path: '/settings', element: <p>设置页</p> },
      { path: '/room/:roomCode', element: <p>房间页</p> },
    ],
    { initialEntries: [path] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
  return router;
}

function percentOf(count: number, total: number) {
  return Math.round((count / total) * 100);
}

beforeAll(async () => {
  // Load the game product UI modules once so the pages do not wait on a cold import.
  await loadClientProductUi();
});

beforeEach(() => {
  mocks.auth = { user: REGISTERED_USER, loading: false };
  mocks.stats = {
    data: undefined,
    isError: false,
    isFetching: false,
    refetch: vi.fn(() => Promise.resolve()),
  };
  mocks.fetchUserUnlocks.mockReset();
});

describe('UnlocksPage', () => {
  it('reserves 100% for a complete collection even when only one portrait is missing', async () => {
    const missing = AVATAR_IDS.find((id) => !FREE_AVATAR_IDS.has(id));
    mocks.stats.data = { unlockedItems: AVATAR_IDS.filter((id) => id !== missing) };
    await renderAt('/unlocks');
    expect(await screen.findByText('已收集 · 99%')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: '收集进度' })).toHaveAttribute('value', '99');
  });

  it('does not prompt players to earn more in a completed category', async () => {
    mocks.stats.data = { unlockedItems: [...AVATAR_IDS] };
    await renderAt('/unlocks');
    expect(await screen.findByText('本类已集齐 · 100%')).toBeInTheDocument();
    expect(screen.queryByText(/继续游玩解锁更多/)).not.toBeInTheDocument();
  });

  it('shows the own collection by category and resets the rarity filter on a tab change', async () => {
    mocks.stats.data = { unlockedItems: [UNLOCKED_NAME_STYLE] };
    await renderAt('/unlocks');

    expect(await screen.findByRole('heading', { name: '解锁一览' })).toBeInTheDocument();
    const avatarPercent = percentOf(FREE_AVATAR_IDS.size, AVATAR_IDS.length);
    expect(await screen.findByText(`已收集 · ${avatarPercent}%`)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(AVATAR_IDS.length);

    await pickSelectOption(screen, '稀有度', '史诗');
    expect(screen.getByRole('heading', { name: '头像进度' })).toBeVisible();
    expect(screen.getByText(`${FREE_AVATAR_IDS.size}/${AVATAR_IDS.length}`)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: '名字' }));

    expect(selectedText(screen, '稀有度')).toBe('全部');
    expect(screen.getByRole('heading', { name: '名字进度' })).toBeVisible();
    const grid = screen.getByRole('tabpanel', { name: '名字' });
    const cells = within(grid).getAllByRole('listitem');
    expect(cells).toHaveLength(NAME_STYLE_IDS.length);
    expect(cells[0]).toHaveAccessibleName(NAME_STYLE_NAMES[UNLOCKED_NAME_STYLE]);
    expect(cells[0]?.textContent).toBe(NAME_STYLE_NAMES[UNLOCKED_NAME_STYLE]);
    expect(within(grid).getAllByRole('listitem', { name: '未解锁' })).toHaveLength(
      NAME_STYLE_IDS.length - 1,
    );
    expect(screen.getByText(`1/${NAME_STYLE_IDS.length}`)).toBeInTheDocument();
  });

  it.each(['/unlocks', '/unlocks?userId=user-2'])(
    'explains an empty rarity filter at %s',
    async (path) => {
      mocks.stats.data = { unlockedItems: [] };
      mocks.fetchUserUnlocks.mockResolvedValue({ unlockedItems: [] });
      await renderAt(path);
      await userEvent.click(await screen.findByRole('tab', { name: '宠物' }));
      const count = screen.getAllByRole('listitem').length;
      const progress = screen.getByText(new RegExp(`^\\d+/${count}$`)).textContent;
      await pickSelectOption(screen, '稀有度', '稀有');
      expect(screen.getByRole('status')).toHaveTextContent('本类没有符合该稀有度的物品');
      expect(screen.getByText(String(progress))).toBeVisible();
      await pickSelectOption(screen, '稀有度', '全部');
      expect(screen.queryByText('本类没有符合该稀有度的物品')).toBeNull();
      expect(screen.getAllByRole('listitem')).toHaveLength(count);
    },
  );

  it('shows guests only the free items, ignoring any cached stats', async () => {
    mocks.auth = { user: null, loading: false };
    mocks.stats.data = { unlockedItems: [UNLOCKED_NAME_STYLE] };
    await renderAt('/unlocks');

    await userEvent.click(await screen.findByRole('tab', { name: '名字' }));

    expect(screen.getAllByRole('listitem', { name: '未解锁' })).toHaveLength(NAME_STYLE_IDS.length);
    const lockedName = NAME_STYLE_NAMES[UNLOCKED_NAME_STYLE];
    if (!lockedName) throw new Error('Missing name style fixture');
    expect(screen.queryByText(lockedName)).not.toBeInTheDocument();
  });

  it("shows another player's collection and returns to the room", async () => {
    mocks.fetchUserUnlocks.mockResolvedValue({ unlockedItems: [] });
    const router = await renderAt('/unlocks/1234?userId=user-2&displayName=狼王');

    expect(await screen.findByRole('heading', { name: '狼王的收藏' })).toBeInTheDocument();
    expect(mocks.fetchUserUnlocks).toHaveBeenCalledWith('user-2', expect.any(AbortSignal));
    const avatarPercent = percentOf(FREE_AVATAR_IDS.size, AVATAR_IDS.length);
    expect(await screen.findByText(`已收集 · ${avatarPercent}%`)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(router.state.location.pathname).toBe('/room/1234');
  });

  it('offers a retry when the collection fails to load', async () => {
    mocks.fetchUserUnlocks.mockRejectedValueOnce(new Error('offline'));
    mocks.fetchUserUnlocks.mockResolvedValueOnce({ unlockedItems: [] });
    await renderAt('/unlocks?userId=user-2');

    expect(await screen.findByRole('alert')).toHaveTextContent('加载失败');
    await userEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByRole('heading', { level: 2, name: '头像进度' })).toBeInTheDocument();
    expect(screen.getByText('TA 的藏册')).toBeVisible();
  });
});
