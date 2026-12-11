import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { DrawbluffStatsPanel } from '../DrawbluffStatsPanel';

const query = vi.hoisted(() => {
  const counts = {
    correctGuesses: 0,
    votesCast: 0,
    fooledPlayers: 0,
    drawingGuesses: 0,
    flowersReceived: 0,
    eggsReceived: 0,
    tomatoesReceived: 0,
  };
  const state: {
    data: ({ gameType: 'drawbluff'; gamesPlayed: number } & typeof counts) | undefined;
    isPending: boolean;
    isError: boolean;
    counts: typeof counts;
  } = { data: undefined, isPending: false, isError: false, counts };
  return state;
});
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: () => query,
}));

it('reports loading/error/empty counts and avoids duplicate profile game counts', () => {
  const onGamesPlayedChange = vi.fn();
  query.isPending = true;
  const view = render(
    <DrawbluffStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />,
  );
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(null);
  query.isPending = false;
  query.isError = true;
  view.rerender(<DrawbluffStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.getByRole('alert')).toHaveTextContent('画里有话战绩加载失败');
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(null);
  query.isError = false;
  query.data = { gameType: 'drawbluff', gamesPlayed: 0, ...query.counts };
  view.rerender(<DrawbluffStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.getByText('暂无画里有话战绩')).toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(0);
  query.data = { gameType: 'drawbluff', gamesPlayed: 2, ...query.counts };
  view.rerender(<DrawbluffStatsPanel userId="user" onGamesPlayedChange={onGamesPlayedChange} />);
  expect(screen.queryByText('2局')).not.toBeInTheDocument();
  expect(onGamesPlayedChange).toHaveBeenLastCalledWith(2);
  view.rerender(<DrawbluffStatsPanel userId="user" />);
  expect(screen.getByText('2局')).toBeInTheDocument();
});
