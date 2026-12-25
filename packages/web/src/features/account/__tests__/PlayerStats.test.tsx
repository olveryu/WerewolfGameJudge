import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiClient } from '@/platform/http/client';
import { pickSelectOption } from '@/test-utils/select';

import { PlayerStats } from '../PlayerStats';

const viewer = vi.hoisted(() => ({ id: 'viewer', isAnonymous: false }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: viewer, loading: false }),
}));
vi.mock('@/games/werewolf/hooks/useWerewolfPublicStats', () => ({
  useWerewolfPublicStats: () => ({
    isPending: false,
    isError: false,
    data: { campStats: { total: 0, counts: {} } },
  }),
}));

function showStats(initialTab: 'history' | 'stats' = 'history') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerStats
        heading="小林"
        userId="target/1"
        initialGame="werewolf"
        initialTab={initialTab}
      />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const path = '/api/games/werewolf/users/target%2F1/history';
const match = { matchId: 'first/1', completedAt: 1797377882000, practice: true };
const seat = { role: 'seer', seat: 2, team: 'god', score: null, outcome: null, details: null };
const summary = { ...match, ...seat, playerCount: 3 };

function mockHistory(...responses: unknown[]) {
  return vi.spyOn(apiClient, 'json').mockImplementation(async (request) => {
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return request.decode(response);
  });
}

afterEach(() => {
  viewer.isAnonymous = false;
  vi.restoreAllMocks();
});

it('defers history until selected, retries a failure, and resets on game change', async () => {
  const api = mockHistory(
    new Error('offline'),
    { items: [summary], nextCursor: 'more' },
    { items: [], nextCursor: null },
  );
  const user = showStats('stats');
  screen.getByRole('tab', { name: '累计统计' }).focus();
  await user.keyboard('{ArrowRight}');
  await waitFor(() => expect(screen.getByRole('tab', { name: '历史对局' })).toHaveFocus());
  expect(api).not.toHaveBeenCalled();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('战绩加载失败');
  expect(screen.queryByText('还没有狼人杀对局')).toBeNull();
  await user.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('button', { name: /^3号\s*预言家\s*神/ })).toBeVisible();
  await pickSelectOption(screen, '选择游戏', '瞎掰王');
  expect(await screen.findByText('还没有瞎掰王对局')).toBeVisible();
  expect(screen.queryByText('加载更多')).toBeNull();
  expect(api.mock.calls.map(([request]) => request.path)).toEqual([
    path,
    path,
    '/api/games/fibking/users/target%2F1/history',
  ]);
});

it('retains previous pages on retry, then shows the selected practice match by seat and viewer', async () => {
  const api = mockHistory(
    { items: [summary], nextCursor: 'a+/=' },
    new Error('offline'),
    {
      items: [{ ...summary, practice: false, matchId: 'second', role: 'wolf', team: 'wolf' }],
      nextCursor: null,
    },
    {
      ...match,
      roomCode: '1234',
      players: [
        { ...seat, displayName: '小林', avatarUrl: null, isTarget: true, isSelf: false },
        {
          ...seat,
          seat: 0,
          role: 'villager',
          team: 'villager',
          displayName: '小王',
          avatarUrl: null,
          isTarget: false,
          isSelf: true,
        },
        {
          ...seat,
          seat: 1,
          role: 'wolf',
          team: 'wolf',
          displayName: null,
          avatarUrl: null,
          isTarget: false,
          isSelf: false,
        },
      ],
    },
  );
  const user = showStats();
  await user.click(await screen.findByRole('button', { name: '加载更多' }));
  await user.click(await screen.findByRole('button', { name: '重试' }));
  // The side's label shows even when it repeats the role name (a wolf on the wolves' side).
  await screen.findByRole('button', { name: /^3号\s*狼人\s*狼人\s*3 人局/ });
  expect(screen.queryByText('加载更多')).toBeNull();
  await user.click(screen.getByRole('button', { name: /练习局/ }));
  const dialog = within(await screen.findByRole('dialog', { name: '对局详情' }));
  expect(await dialog.findByRole('heading', { name: '狼人杀 · 3 人局' })).toBeVisible();
  // No outcome is recorded: the sides in their declared order, each seat in its side's block.
  const players = dialog.getAllByRole('listitem').filter((item) => item.closest('.match-grid'));
  expect(players.map((player) => player.textContent)).toEqual([
    '2匿名玩家狼人',
    '3小林预言家',
    '1小王平民',
  ]);
  expect(dialog.getByRole('img', { name: '1号，我的座位' })).toBeVisible();
  expect(players[1]).toHaveAttribute('aria-current', 'true');
  expect(players[2]).not.toHaveAttribute('aria-current');
  expect(dialog.getByText('练习局')).toBeVisible();
  expect(dialog.getByText('房间 1234')).toBeVisible();
  await user.click(dialog.getByRole('button', { name: '返回' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '对局详情' })).toBeNull());
  expect(screen.getByRole('button', { name: /^3号\s*狼人/ })).toBeVisible();
  expect(api.mock.calls.map(([request]) => request.path)).toEqual([
    path,
    `${path}?cursor=a%2B%2F%3D`,
    `${path}?cursor=a%2B%2F%3D`,
    `${path}/first%2F1`,
  ]);
});

it('guides anonymous viewers to bind without requesting history', async () => {
  viewer.isAnonymous = true;
  const api = mockHistory();
  showStats();
  expect(await screen.findByText(/注册或绑定账号/)).toBeVisible();
  expect(api).not.toHaveBeenCalled();
});

it('retries unavailable details and labels a recorded winning team without guessing from the target', async () => {
  const loser = { ...seat, role: null, team: 'purple', outcome: 'loss' };
  const api = mockHistory(
    { items: [{ ...summary, ...loser }], nextCursor: null },
    new Error('unavailable'),
    {
      ...match,
      roomCode: '1234',
      players: [
        { ...loser, displayName: '小林', avatarUrl: null, isTarget: true, isSelf: true },
        {
          ...loser,
          seat: 1,
          team: 'blue',
          outcome: 'win',
          displayName: '小王',
          avatarUrl: null,
          isTarget: false,
          isSelf: false,
        },
      ],
    },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerStats heading="小林" userId={viewer.id} initialGame="decrypto" initialTab="history" />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^3号\s*失败\s*紫队/ }));
  await user.click(await screen.findByRole('button', { name: '重试' }));
  expect(await screen.findByText('蓝队获胜')).toBeVisible();
  expect(api.mock.calls[2]?.[0].path).toBe('/api/games/decrypto/users/viewer/history/first%2F1');
});

it('counts the recent form over the first page only, however many pages load', async () => {
  const outcomes = ['win', 'loss', 'draw'] as const;
  mockHistory(
    {
      items: outcomes.map((outcome, index) => ({
        ...summary,
        role: null,
        team: 'blue',
        outcome,
        matchId: `m${index}`,
      })),
      nextCursor: 'more',
    },
    {
      items: [{ ...summary, role: null, team: 'blue', outcome: 'win', matchId: 'older' }],
      nextCursor: null,
    },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerStats heading="小林" userId={viewer.id} initialGame="decrypto" initialTab="history" />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const form = await screen.findByRole('group', { name: '最近 3 局 1 胜 1 负 1 平' });
  await user.click(screen.getByRole('button', { name: '加载更多' }));
  await screen.findAllByRole('button', { name: /^3号\s*胜利\s*蓝队/ });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^3号/ })).toHaveLength(4));
  expect(form).toHaveAccessibleName('最近 3 局 1 胜 1 负 1 平');
});
