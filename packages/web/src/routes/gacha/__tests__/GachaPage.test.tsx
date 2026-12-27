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
import { loginRequestStore } from '@/features/auth/loginRequests';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import type { PendingGachaOperation } from '@/features/gacha/services/GachaOperationStore';
import { GachaPage } from '@/routes/gacha/GachaPage';
import { TESTIDS } from '@/testids';

const auth = vi.hoisted<{ user: Pick<User, 'id' | 'isAnonymous'> | null }>(() => ({
  user: { id: 'gacha-user', isAnonymous: false },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({ useGachaStatusQuery: vi.fn() }));
vi.mock('@/features/gacha/queries/gachaMutations', () => ({
  useOpenPackMutation: () => ({ mutateAsync: openPack }),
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
vi.mock('@/utils/useWarmImages', () => ({
  useWarmImages: (sources: readonly string[], reason: string) => {
    warmed.push({ urls: sources, reason });
  },
}));

const { openPack, pending, warmed } = vi.hoisted(() => {
  const pendingSlot: { operation: PendingGachaOperation | null } = { operation: null };
  const warmedImages: { readonly urls: readonly string[]; readonly reason: string }[] = [];
  return { openPack: vi.fn(), pending: pendingSlot, warmed: warmedImages };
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
  auth.user = { id: 'gacha-user', isAnonymous: false };
  pending.operation = null;
  requests.length = 0;
  warmed.length = 0;
  openPack.mockImplementation(deferredRequest);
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

describe('GachaPage login', () => {
  it('presents the welcome gift as a preview and offers binding, not inventory, to guests', async () => {
    auth.user = { id: 'guest', isAnonymous: true };
    setQuery(undefined, false);
    render(page());
    expect(screen.getByText('普通卡包 ×1')).toBeVisible();
    expect(screen.getByText('黄金卡包 ×1')).toBeVisible();
    expect(screen.getByRole('button', { name: '绑定邮箱开启成长' })).toBeVisible();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('button', { name: '开 1 包' })).toBeNull();
    onTestFinished(() => loginRequestStore.getSnapshot()?.settle('cancelled'));
    await userEvent.click(screen.getByRole('button', { name: '绑定邮箱开启成长' }));
    expect(loginRequestStore.getSnapshot()?.request.intent).toBe('bind');
  });

  it('lets visitors read the guarantee and duplicate example without offering inventory actions', async () => {
    auth.user = null;
    setQuery(undefined, false);
    render(page());
    expect(screen.queryByRole('button', { name: '开 1 包' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '概率公示' }));
    expect(await screen.findByText(/第 5 张提升至保底档/)).toBeInTheDocument();
    expect(screen.getByText(/重复的史诗头像「猎人」/)).toHaveTextContent('50 碎片');
    expect(openPack).not.toHaveBeenCalled();
  });

  it('asks a signed-out player to log in without offering 匿名登录', async () => {
    auth.user = null;
    setQuery(undefined, false);
    render(page());
    // The login request is module state: end it so no later test starts with it open.
    onTestFinished(() => loginRequestStore.getSnapshot()?.settle('cancelled'));

    await userEvent.click(screen.getByRole('button', { name: '登录后开卡包' }));

    expect(loginRequestStore.getSnapshot()?.request).toEqual({
      title: '登录',
      subtitle: '登录后即可开卡包',
      offerAnonymous: false,
    });
  });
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
    expect(screen.getByTestId(TESTIDS.gachaEmpty)).toHaveTextContent('每日登录');
    expect(screen.getByTestId(TESTIDS.gachaEmpty)).toHaveTextContent('狼人杀 MVP');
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
});

/** The portrait printed on the bag in front of the page's stack. */
function stackPortrait(): string | null {
  return (
    document
      .querySelector('.pack-stack .pack[data-depth="0"] .pack-cover-portrait img')
      ?.getAttribute('src') ?? null
  );
}

/** How long the first opening may take to load the product UI modules in jsdom. */
const OPENING_LOAD_TIMEOUT_MS = 5000;

/** The portrait printed on the bag in the opening, once it shows. */
async function openingPortrait(): Promise<string | null> {
  const opening = await screen.findByTestId(TESTIDS.gachaPackReveal, undefined, {
    timeout: OPENING_LOAD_TIMEOUT_MS,
  });
  return opening.querySelector('.pack-cover-portrait img')?.getAttribute('src') ?? null;
}

/** Every portrait the page has warmed for its stack's top packs, once each. */
function warmedStack(): string[] {
  return [
    ...new Set(warmed.filter(({ reason }) => reason === 'pack stack').flatMap(({ urls }) => urls)),
  ];
}

/** The portrait the opening last warmed for the run's next pack. */
function warmedNextPack(): readonly string[] | undefined {
  return warmed.findLast(({ reason }) => reason === 'next pack')?.urls;
}

describe('GachaPage pack looks', () => {
  beforeEach(() => {
    // Every draw differs from the last, so a pack that drew its own look would not match.
    let draws = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => (++draws * 0.618034) % 1);
  });
  afterEach(() => vi.mocked(Math.random).mockRestore());

  it('opens the pack the stack shows, then shows the next pack on the stack', async () => {
    setQuery(status, false);
    render(page());
    const top = stackPortrait();
    expect(top).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    expect(await openingPortrait()).toBe(top);
    expect(warmedNextPack() ?? []).toEqual([]);
    // Until the server confirms the pack, it is still the stack's front pack.
    expect(stackPortrait()).toBe(top);

    await act(async () => request(0).resolve(opened('pack-1', 2)));
    // Confirmed: the stack's next pack wears a fresh look, warmed while the opening is shown.
    const next = stackPortrait();
    expect(next).not.toBe(top);
    expect(warmedStack()).toContain(next);
    await tearAndLand();
    await userEvent.click(await screen.findByRole('button', { name: '收下' }));
    await waitFor(() => expect(screen.queryByTestId(TESTIDS.gachaPackReveal)).toBeNull());
    // The opened pack has left the stack: the next one wears a look of its own.
    expect(stackPortrait()).toBe(next);
  });

  it('keeps the stack as it was when the pack fails to open', async () => {
    setQuery(status, false);
    render(page());
    const top = stackPortrait();

    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    expect(await openingPortrait()).toBe(top);
    await act(async () => request(0).reject(new Error('network down')));
    await waitFor(() => expect(screen.queryByTestId(TESTIDS.gachaPackReveal)).toBeNull());

    expect(stackPortrait()).toBe(top);
    await userEvent.click(screen.getByRole('button', { name: '开 1 包' }));
    expect(await openingPortrait()).toBe(top);
  });

  it("recovers an open of the other pool in that pool's warmed look", async () => {
    setQuery({ ...status, goldenPacks: 0 }, false);
    pending.operation = {
      userId: 'gacha-user',
      idempotencyKey: '7f1c2a9e-3b4d-4c5e-8f60-718293a4b5c6',
      createdAtMs: Date.now(),
      request: { operation: 'open', packType: 'golden' },
    };
    render(page());
    const top = stackPortrait();
    const warmedBefore = warmedStack();
    expect(warmedBefore).toHaveLength(2);
    expect(warmedBefore).toContain(top);

    await userEvent.click(screen.getByRole('button', { name: '恢复待确认操作' }));
    const golden = await openingPortrait();
    expect(golden).not.toBe(top);
    expect(warmedBefore).toContain(golden);
    expect(openPack).toHaveBeenCalledWith('golden');
  });

  it('warms each next pack of a run and opens it in that look', async () => {
    setQuery(status, false);
    render(page());
    const top = stackPortrait();

    await userEvent.click(screen.getByRole('button', { name: '连开 3 包' }));
    expect(await openingPortrait()).toBe(top);
    const second = warmedNextPack();
    expect(second).toHaveLength(1);
    expect(second).not.toEqual([top]);

    await act(async () => request(0).resolve(opened('pack-1', 2)));
    await tearAndLand();
    await userEvent.click(await screen.findByRole('button', { name: '下一包 · 剩 2' }));
    await waitFor(() =>
      expect([
        screen
          .getByTestId(TESTIDS.gachaPackReveal)
          .querySelector('.pack-cover-portrait img')
          ?.getAttribute('src'),
      ]).toEqual(second),
    );
    const third = warmedNextPack();
    expect(third).toHaveLength(1);
    expect(third).not.toEqual(second);
  });
});
