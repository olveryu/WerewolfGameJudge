/** Shard exchange uses the shared confirmation before submitting a mutation. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { ShardExchangePage } from '@/routes/shardExchange/ShardExchangePage';
import { showAlert } from '@/utils/alert';

const mocks = vi.hoisted(() => ({ exchange: vi.fn(() => Promise.resolve()) }));

vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showAlert: vi.fn(),
}));
vi.mock('@/features/account/queries/useUserStatsQuery', () => ({
  useUserStatsQuery: () => ({ data: { unlockedItems: [] }, isLoading: false }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: { shards: 100_000 }, isLoading: false }),
}));
vi.mock('@/features/gacha/queries/gachaMutations', () => ({
  useExchangeShardMutation: () => ({ mutateAsync: mocks.exchange, isPending: false }),
  usePendingGachaOperation: () => ({ pendingOperation: null, confirmRecovery: vi.fn() }),
}));
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: () => <span data-testid="resident-tile" />,
}));
vi.mock('@/routes/gacha/components/RewardPreview', () => ({
  RewardPreview: () => null,
}));
vi.mock('@/features/product/model/rewardDisplayName', () => ({
  getRewardDisplayName: (_productUi: unknown, _type: string, id: string) => id,
}));

beforeAll(async () => {
  await loadClientProductUi();
});

it('opens the shared confirmation and exchanges only after approval', async () => {
  const router = createMemoryRouter(
    [{ path: '/shard-exchange/:roomCode?', element: <ShardExchangePage /> }],
    { initialEntries: ['/shard-exchange'] },
  );
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    render(<RouterProvider router={router} />);
  });

  const [firstExchange] = screen.getAllByRole('button', { name: /^用 \d+ 碎片兑换「/ });
  if (firstExchange === undefined) throw new Error('No exchange button rendered');
  await userEvent.click(firstExchange);

  expect(showAlert).toHaveBeenCalledWith(
    '确认兑换',
    expect.any(String),
    expect.objectContaining({ kind: 'confirm' }),
  );
  expect(mocks.exchange).not.toHaveBeenCalled();
  const confirm = vi.mocked(showAlert).mock.calls[0]?.[2]?.confirm;
  if (confirm?.label !== '兑换') throw new Error('Missing 兑换 confirmation key');
  const { onPress } = confirm;
  // The confirmation runs outside React.
  await act(async () => {
    await onPress();
  });
  expect(mocks.exchange).toHaveBeenCalledTimes(1);
});

it('keeps the confirmed cell busy and holds the other cells while the exchange runs', async () => {
  let settle = () => {};
  mocks.exchange.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      settle = resolve;
    }),
  );
  vi.mocked(showAlert).mockClear();
  const router = createMemoryRouter(
    [{ path: '/shard-exchange/:roomCode?', element: <ShardExchangePage /> }],
    { initialEntries: ['/shard-exchange'] },
  );
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  const [first, second] = screen.getAllByRole('button', { name: /^用 \d+ 碎片兑换「/ });
  if (first === undefined || second === undefined) throw new Error('Expected two exchange keys');
  await userEvent.click(first);
  const confirm = vi.mocked(showAlert).mock.calls[0]?.[2]?.confirm;
  if (confirm?.label !== '兑换') throw new Error('Missing 兑换 confirmation key');
  const { onPress } = confirm;
  await act(async () => {
    await onPress();
  });
  expect(first).toHaveAttribute('aria-busy', 'true');
  expect(first).not.toBeDisabled();
  expect(second).toBeDisabled();
  await act(async () => settle());
  expect(second).toBeEnabled();
});
