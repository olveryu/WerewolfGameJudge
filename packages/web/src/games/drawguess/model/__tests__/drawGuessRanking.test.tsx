import { getDrawGuessViewModel } from '@game-judge/game-engine/games/drawguess/public';
import { render, screen } from '@testing-library/react';

import { playDrawGuessTestGame } from '@/test-utils/drawguessState';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import {
  buildDrawGuessFinalRanking,
  rankDrawGuessTotals,
  toDrawGuessStandingsRows,
} from '../drawGuessRanking';

const seats = seatSource([0, 1, 2, 3].map((seat) => seatViewModel(seat)));

describe('drawguess ranking', () => {
  it('ranks the final totals with ties and shows each drawer’s reactions, zeros included', () => {
    const ended = playDrawGuessTestGame([
      { guessers: [1, 2], filesDrawing: false },
      { guessers: [0, 3], filesDrawing: false },
    ]);
    const viewModel = getDrawGuessViewModel(ended, 0, 0);
    const rows = buildDrawGuessFinalRanking({ viewModel, effectiveSeat: 0, seats });
    expect(rows).toHaveLength(4);
    expect(rows[0]!.rank).toBe(1);
    for (const row of rows) {
      expect(row.value).toMatch(/^\d+ 分$/);
      expect(row.bar.gain).toBe(0);
    }
    const leader = rows[0]!;
    expect(leader.bar.base).toBe(1);
    render(<>{rows[3]!.detail}</>);
    expect(screen.getAllByRole('img').length).toBeGreaterThan(0);
  });

  it('leads an all-zero table with 0 so every bar stays empty', () => {
    const ended = playDrawGuessTestGame([]);
    const viewModel = getDrawGuessViewModel(ended, 0, 0);
    const ranked = rankDrawGuessTotals(viewModel, () => 0);
    expect(ranked.every((entry) => entry.rank === 1)).toBe(true);
    const rows = toDrawGuessStandingsRows({ ranked, viewModel, effectiveSeat: null, seats });
    expect(rows.every((row) => row.bar.base === 0 && row.value === '0 分')).toBe(true);
    expect(rows.some((row) => row.isSelf)).toBe(false);
  });
});
