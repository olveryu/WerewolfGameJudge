import {
  type ForeheadPublicStats,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { presentMatchSeat } from '@/games/model/MatchResult';

import { foreheadMatchResult, ForeheadStatsPanel } from '../ForeheadStatsPanel';

interface Reading<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
}
const reads = vi.hoisted(() => {
  const query: Reading<ForeheadPublicStats> = { data: undefined, isPending: false, isError: false };
  const settlement: Reading<boolean> = { data: undefined, isPending: true, isError: false };
  return { query, settlement, isStatsEnabled: false };
});
const { query, settlement } = reads;
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: (options: { readonly queryKey: readonly unknown[]; readonly enabled?: boolean }) => {
    if (options.queryKey.includes('settlement')) return settlement;
    reads.isStatsEnabled = options.enabled !== false;
    return query;
  },
}));

const stats = (values: Partial<ForeheadPublicStats>): ForeheadPublicStats => ({
  gameType: 'forehead',
  gamesPlayed: 0,
  solved: 0,
  wins: 0,
  asks: 0,
  mistakes: 0,
  ...values,
});

/** The value beside a row's label. */
const valueOf = (label: string) => screen.getByText(label).parentElement?.textContent;

it('tells loading, failure and an empty record apart from a zero', () => {
  const onGamesPlayedChange = vi.fn();
  query.isPending = true;
  const view = render(
    <ForeheadStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />,
  );
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(null);
  query.isPending = false;
  query.isError = true;
  view.rerender(<ForeheadStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.getByRole('alert')).toHaveTextContent('猜猜我是谁战绩加载失败');
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(null);
  query.isError = false;
  query.data = stats({});
  view.rerender(<ForeheadStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.getByText('暂无猜猜我是谁战绩')).toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(0);
});

it('tells a record that is still being written apart from a zero and from an older total', () => {
  const onGamesPlayedChange = vi.fn();
  const panel = () => (
    <ForeheadStatsPanel
      userId="user"
      onGamesPlayedChange={onGamesPlayedChange}
      settlingGameEndedAt={9_000}
    />
  );
  // The numbers are read after the check, so a game found there is already in them.
  Object.assign(settlement, { data: undefined, isPending: true, isError: false });
  const view = render(panel());
  expect(reads.isStatsEnabled).toBe(false);

  Object.assign(settlement, { data: false, isPending: false });
  query.data = stats({});
  view.rerender(panel());
  expect(reads.isStatsEnabled).toBe(true);
  expect(screen.getByText('战绩同步中')).toBeInTheDocument();
  expect(screen.queryByText('暂无猜猜我是谁战绩')).not.toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(null);

  // Never the server's number plus one: the older total stands, with a word about it.
  query.data = stats({ gamesPlayed: 4, solved: 3 });
  view.rerender(panel());
  expect(screen.getByText('战绩同步中，还没有算上刚结束的这一局。')).toBeInTheDocument();
  expect(valueOf('猜中局数')).toContain('3局');
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(4);

  settlement.data = true;
  query.data = stats({ gamesPlayed: 5, solved: 4 });
  view.rerender(panel());
  expect(screen.queryByText(/战绩同步中/)).not.toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(5);

  // The check itself failed: an unverified zero is unknown, a real total still shows.
  Object.assign(settlement, { data: undefined, isError: true });
  view.rerender(panel());
  expect(valueOf('猜中局数')).toContain('4局');
  query.data = stats({});
  view.rerender(panel());
  expect(screen.getByRole('alert')).toHaveTextContent('猜猜我是谁战绩加载失败');
});

it('derives the total, the average and the win rate from the recorded counts', () => {
  query.data = stats({ gamesPlayed: 3, solved: 2, wins: 1, asks: 5, mistakes: 2 });
  render(<ForeheadStatsPanel userId="user" />);
  expect(valueOf('完成局数')).toContain('3局');
  expect(valueOf('猜中局数')).toContain('2局');
  expect(valueOf('获胜局数')).toContain('1局');
  expect(valueOf('胜率')).toContain('33.3%');
  expect(valueOf('提问')).toContain('5次');
  expect(valueOf('猜错')).toContain('2次');
  expect(valueOf('累计 💩')).toContain('7枚');
  expect(valueOf('平均每局 💩')).toContain('2.3枚／局');
});

it('leaves the game count to a profile that already shows it', () => {
  const onGamesPlayedChange = vi.fn();
  query.data = stats({ gamesPlayed: 2, solved: 1 });
  render(<ForeheadStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.queryByText('完成局数')).not.toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(2);
});

it('presents a match-history seat by its card, how it finished and what it cost', () => {
  const [card] = getForeheadDeck('animals');
  const seat = { seat: 0, role: card?.id ?? null, team: null, score: null };
  expect(
    presentMatchSeat(foreheadMatchResult, {
      ...seat,
      outcome: 'win',
      details: { rank: 1, penalty: 3, asks: 2, mistakes: 1 },
    }),
  ).toMatchObject({
    headline: card?.name,
    outcome: 'win',
    facts: ['第 1 名', '累计 3 💩', '提问 2 次', '猜错 1 次'],
  });
});
