import {
  type ForeheadPublicStats,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { presentMatchSeat } from '@/games/model/MatchResult';

import { getForeheadCardArt } from '../../model/cardArt';
import { foreheadMatchResult, ForeheadStatsPanel } from '../ForeheadStatsPanel';

interface Reading<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
}
const reads = vi.hoisted(() => {
  const query: Reading<ForeheadPublicStats> = { data: undefined, isPending: false, isError: false };
  return { query };
});
const { query } = reads;
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({
    ...query,
    data: query.data === undefined ? undefined : { stats: query.data, isSyncing: false },
  }),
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

it('derives the total, the average and the win rate from the recorded counts', () => {
  query.data = stats({ gamesPlayed: 3, solved: 2, wins: 1, asks: 5, mistakes: 2 });
  render(<ForeheadStatsPanel userId="user" />);
  expect(valueOf('完成局数')).toContain('3局');
  expect(valueOf('猜中局数')).toContain('2局');
  expect(valueOf('获胜局数')).toContain('1局');
  expect(valueOf('胜率')).toContain('33.3%');
  expect(valueOf('提问')).toContain('5次');
  expect(valueOf('猜错')).toContain('2次');
  expect(valueOf('累计罚签')).toContain('7枚');
  expect(valueOf('平均每局罚签')).toContain('2.3枚／局');
});

it('leaves the game count to a profile that already shows it', () => {
  const onGamesPlayedChange = vi.fn();
  query.data = stats({ gamesPlayed: 2, solved: 1 });
  render(<ForeheadStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.queryByText('完成局数')).not.toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(2);
});

describe('a match-history seat', () => {
  const [card] = getForeheadDeck('animals');
  if (card === undefined) throw new Error('The animal pack is empty');
  /** What every seat shows: the card it was, by name and by picture. */
  const identity = {
    headline: card.name,
    portrait: { gameType: 'forehead', roleId: card.id, url: getForeheadCardArt(card.id) },
    team: null,
  };
  const seat = { seat: 0, role: card.id, team: null, score: null };

  it.each([
    [
      'the winner',
      'win',
      { penalty: 3, rank: 1, solved: 1, wins: 1, asks: 2, mistakes: 1 },
      ['第 1 名', '累计 3 枚罚签', '提问 2 次', '猜错 1 次'],
    ],
    [
      'a win that cost nothing',
      'win',
      { penalty: 0, rank: 1, solved: 1, wins: 1, asks: 0, mistakes: 0 },
      ['第 1 名', '累计 0 枚罚签', '提问 0 次', '猜错 0 次'],
    ],
    [
      'a player the host removed, without a rank or an outcome',
      null,
      { penalty: 1, exited: 1, solved: 0, wins: 0, asks: 0, mistakes: 1 },
      ['已退出', '累计 1 枚罚签', '提问 0 次', '猜错 1 次'],
    ],
    [
      'a player who gave up, in a record of the earlier rules',
      null,
      { penalty: 2, surrendered: 1, solved: 0, wins: 0, asks: 2, mistakes: 0 },
      ['已认输', '累计 2 枚罚签', '提问 2 次', '猜错 0 次'],
    ],
  ] as const)(
    'shows the card, how it finished and what it cost: %s',
    (_who, outcome, details, facts) => {
      expect(presentMatchSeat(foreheadMatchResult, { ...seat, outcome, details })).toEqual({
        ...identity,
        outcome,
        facts,
      });
    },
  );
});
